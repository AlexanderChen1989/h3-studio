import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";

export const dataDir = (): string => process.env.H3V_DATA_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), "data");

/** Resolve a data-relative path, refusing anything that escapes the data root. */
export function dataPath(rel: string): string {
  const root = path.resolve(/*turbopackIgnore: true*/ dataDir());
  const abs = path.resolve(/*turbopackIgnore: true*/ root, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error("非法路径");
  return abs;
}

export const MEDIA_EXT: Record<string, "image" | "video" | "audio"> = {
  ".png": "image", ".jpg": "image", ".jpeg": "image", ".webp": "image",
  ".mp4": "video", ".mov": "video", ".webm": "video",
  ".wav": "audio", ".mp3": "audio", ".m4a": "audio", ".flac": "audio",
  // What phones record (员工移动端 2026-10-26): Android Chrome Ogg / WebM Opus, some recorders AAC.
  ".ogg": "audio", ".opus": "audio", ".aac": "audio", ".weba": "audio",
};
export const extOf = (filename: string): string => path.extname(filename).toLowerCase();
export const mediaKind = (filename: string) => MEDIA_EXT[extOf(filename)] ?? null;
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
export const UPLOAD_ID_RE = /^up_[0-9a-f]{10}\.[a-z0-9]{2,5}$/;
export function uploadRel(uploadId: string): string {
  if (!UPLOAD_ID_RE.test(uploadId)) throw new Error("上传标识无效");
  return `tmp/${uploadId}`;
}

export async function saveStream(body: ReadableStream<Uint8Array>, rel: string, maxBytes = MAX_UPLOAD_BYTES): Promise<number> {
  const abs = dataPath(rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.length;
      cb(size > maxBytes ? new Error("文件超过 500MB 上限") : null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(body as unknown as WebReadableStream), limit, fs.createWriteStream(abs));
  } catch (e) {
    fs.rmSync(abs, { force: true });
    throw e;
  }
  return size;
}

export function moveFile(fromRel: string, toRel: string): void {
  const to = dataPath(toRel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(dataPath(fromRel), to);
}

/** Where AI 设计音色 keeps each job's candidates until one is saved; unsaved ones go after a day. */
export const VOICE_DESIGN_DIR = "files/gen/vd";

/** Removes the folders directly under `rel` last changed before `olderThanMs` ago (e.g. unsaved 音色 candidates). */
export function sweepDirs(rel: string, olderThanMs: number): void {
  const dir = dataPath(rel);
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const abs = path.join(dir, name);
    const st = fs.statSync(abs, { throwIfNoEntry: false });
    if (st?.isDirectory() && Date.now() - st.mtimeMs > olderThanMs) fs.rmSync(abs, { recursive: true, force: true });
  }
}

export function copyFile(fromRel: string, toRel: string): void {
  const to = dataPath(toRel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(dataPath(fromRel), to);
}

export function removeFiles(rels: (string | null | undefined)[]): void {
  for (const r of rels) if (r) fs.rmSync(dataPath(r), { force: true });
}

/**
 * Bytes start…end of a file as a web stream that reads only when pulled. `Readable.toWeb(fs.createReadStream())` keeps
 * a flow scheduled after a pull, so a browser hanging up mid-video (seek, close) made it enqueue into the cancelled
 * stream: uncaught "Invalid state: Controller is already closed".
 */
export function fileStream(abs: string, start: number, end: number, chunk = 64 * 1024): ReadableStream<Uint8Array> {
  let fh: fs.promises.FileHandle | undefined;
  let pos = start;
  let done = false;
  const close = async () => {
    done = true;
    const h = fh;
    fh = undefined;
    await h?.close();
  };
  return new ReadableStream<Uint8Array>({
    async start() { fh = await fs.promises.open(abs, "r"); },
    async pull(controller) {
      const want = Math.min(chunk, end + 1 - pos);
      const buf = new Uint8Array(Math.max(0, want));
      const { bytesRead } = want > 0 && fh ? await fh.read(buf, 0, want, pos) : { bytesRead: 0 };
      if (done) return; // cancelled while reading
      if (!bytesRead) {
        await close();
        return controller.close();
      }
      pos += bytesRead;
      controller.enqueue(bytesRead === want ? buf : buf.subarray(0, bytesRead));
    },
    cancel: close,
  });
}

export function parseRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return "invalid";
  let start: number;
  let end: number;
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start > end || start >= size ? "invalid" : { start, end };
}
