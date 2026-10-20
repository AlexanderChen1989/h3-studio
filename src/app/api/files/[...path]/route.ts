import fs from "node:fs";
import path from "node:path";
import { dataDir, dataPath, fileStream, parseRange } from "@/lib/files";
import { requestAuth } from "@/lib/http";

const TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
  ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".flac": "audio/flac",
};
const ROOTS = new Set(["files", "thumbs", "exports"]);
type Ctx = { params: Promise<{ path: string[] }> };

async function serve(req: Request, ctx: Ctx, head: boolean): Promise<Response> {
  // Streams bytes outside route(), so it signs the request in itself. Paths carry random ids: any signed-in user may fetch.
  const auth = requestAuth(req);
  if (!auth) return new Response("unauthorized", { status: 401 });
  if (auth.user.mustChangePassword) return new Response("must change password", { status: 403 });
  const parts = (await ctx.params).path;
  // Segments arrive already decoded ("..%2F" becomes "../"), so reject separators and dot segments outright,
  // then check the resolved path's top-level folder rather than the raw first segment.
  if (!parts.length || parts.some((p) => !p || p === "." || p === ".." || /[\\/]/.test(p))) return new Response("forbidden", { status: 403 });
  let abs: string;
  try { abs = dataPath(parts.join("/")); } catch { return new Response("forbidden", { status: 403 }); }
  if (!ROOTS.has(path.relative(path.resolve(/*turbopackIgnore: true*/ dataDir()), abs).split(path.sep)[0])) return new Response("forbidden", { status: 403 });
  const stat = fs.statSync(abs, { throwIfNoEntry: false });
  if (!stat?.isFile()) return new Response("not found", { status: 404 });
  const url = new URL(req.url);
  const headers = new Headers({
    "content-type": TYPES[path.extname(abs).toLowerCase()] ?? "application/octet-stream",
    "accept-ranges": "bytes", "cache-control": "private, no-cache",
  });
  if (url.searchParams.has("dl")) {
    const name = url.searchParams.get("name") || path.basename(abs);
    headers.set("content-disposition", `attachment; filename="download${path.extname(abs)}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  }
  const range = parseRange(req.headers.get("range"), stat.size);
  if (range === "invalid") return new Response(null, { status: 416, headers: { "content-range": `bytes */${stat.size}` } });
  const { start, end } = range ?? { start: 0, end: stat.size - 1 };
  headers.set("content-length", String(end - start + 1));
  if (range) headers.set("content-range", `bytes ${start}-${end}/${stat.size}`);
  const body = head ? null : fileStream(abs, start, end);
  return new Response(body, { status: range ? 206 : 200, headers });
}

export const GET = (req: Request, ctx: Ctx) => serve(req, ctx, false);
export const HEAD = (req: Request, ctx: Ctx) => serve(req, ctx, true);
