import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
export const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
export const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

export type ProbeInfo = { width: number | null; height: number | null; durationSec: number | null; hasVideo: boolean; hasAudio: boolean };
type ProbeJson = { streams?: { codec_type?: string; width?: number; height?: number }[]; format?: { duration?: string } };

export async function probe(abs: string): Promise<ProbeInfo> {
  const { stdout } = await run(FFPROBE, ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", abs]);
  const j = JSON.parse(stdout) as ProbeJson;
  const v = j.streams?.find((s) => s.codec_type === "video");
  const d = Number(j.format?.duration);
  return {
    width: v?.width ?? null, height: v?.height ?? null,
    durationSec: Number.isFinite(d) && d > 0 ? d : null,
    hasVideo: !!v, hasAudio: !!j.streams?.some((s) => s.codec_type === "audio"),
  };
}

export async function makeThumb(srcAbs: string, destAbs: string, kind: "image" | "video"): Promise<void> {
  fs.mkdirSync(path.dirname(destAbs), { recursive: true });
  const grab = (seek: string[]) => run(FFMPEG, ["-y", "-v", "error", ...seek, "-i", srcAbs, "-frames:v", "1", "-vf", "scale='min(480,iw)':-2", "-q:v", "4", destAbs]);
  if (kind === "image") return void (await grab([]));
  try {
    await grab(["-ss", "0.5"]);
    if (!fs.existsSync(destAbs) || fs.statSync(destAbs).size === 0) throw new Error("empty");
  } catch {
    await grab([]);
  }
}

/** The image as a JPEG that fits 768×768 (for vision models; smaller images keep their size). */
export async function visionJpeg(srcAbs: string): Promise<Buffer> {
  const { stdout } = await run(FFMPEG, ["-v", "error", "-i", srcAbs, "-frames:v", "1", "-vf", "scale='min(768,iw)':'min(768,ih)':force_original_aspect_ratio=decrease", "-q:v", "3", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], { encoding: "buffer", maxBuffer: 16 * 1024 * 1024 });
  return stdout as Buffer;
}

export async function remuxFaststart(abs: string): Promise<void> {
  const tmp = `${abs}.tmp.mp4`;
  await run(FFMPEG, ["-y", "-v", "error", "-i", abs, "-c", "copy", "-movflags", "+faststart", tmp]);
  fs.renameSync(tmp, abs);
}

export async function changeTempo(srcAbs: string, destAbs: string, speed: number): Promise<void> {
  await run(FFMPEG, ["-y", "-v", "error", "-i", srcAbs, "-filter:a", `atempo=${speed}`, destAbs]);
}

/** Mono 16-bit samples of `abs` at `rate` Hz. */
async function pcm(abs: string, rate: number): Promise<Buffer> {
  const { stdout } = (await run(FFMPEG, ["-v", "error", "-i", abs, "-ac", "1", "-ar", String(rate), "-f", "s16le", "-"], { encoding: "buffer", maxBuffer: 256 * 1024 * 1024 })) as unknown as { stdout: Buffer };
  return stdout;
}

/** The RMS and peak level of an audio file, in dBFS. */
export async function audioLevel(abs: string): Promise<{ rms: number; peak: number }> {
  const b = await pcm(abs, 16000);
  const n = Math.floor(b.length / 2);
  let sum = 0, peak = 0;
  for (let i = 0; i < n; i++) {
    const v = b.readInt16LE(i * 2) / 32768;
    sum += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-6));
  return { rms: db(Math.sqrt(sum / Math.max(n, 1))), peak: db(peak) };
}

/** What a 对白 line is levelled to: Ming's plain clones come out near it, its emotion and direction tasks 4–8 dB under. */
const LINE_RMS_DB = -20;
const LINE_PEAK_DB = -1;

/**
 * 对白 · TTS: the lines in order, each levelled to LINE_RMS_DB (without its peak passing LINE_PEAK_DB) and played at its
 * tempo (pitch kept), with `gapSec` of silence between them, as one mono 44.1 kHz file.
 */
export async function joinLines(lines: { abs: string; tempo: number }[], gapSec: number, destAbs: string): Promise<void> {
  const gains = await Promise.all(lines.map(async (l) => {
    const { rms, peak } = await audioLevel(l.abs);
    return Math.min(LINE_RMS_DB - rms, LINE_PEAK_DB - peak);
  }));
  const parts: string[] = [];
  const filters = lines.map((l, i) => {
    parts.push(`[a${i}]`);
    if (i < lines.length - 1) parts.push(`[g${i}]`);
    const gap = i < lines.length - 1 ? `;aevalsrc=0:s=44100:d=${gapSec}[g${i}]` : "";
    return `[${i}:a]aformat=sample_rates=44100:channel_layouts=mono,volume=${gains[i].toFixed(2)}dB,atempo=${lines[i].tempo}[a${i}]${gap}`;
  });
  const graph = `${filters.join(";")};${parts.join("")}concat=n=${parts.length}:v=0:a=1[out]`;
  fs.mkdirSync(path.dirname(destAbs), { recursive: true });
  await run(FFMPEG, ["-y", "-v", "error", ...lines.flatMap((l) => ["-i", l.abs]), "-filter_complex", graph, "-map", "[out]", destAbs]);
}

/** 0..1 peak per bucket, normalised so the loudest bucket is 1. */
export async function audioPeaks(abs: string, n = 48): Promise<number[]> {
  const stdout = await pcm(abs, 8000);
  const samples = Math.floor(stdout.length / 2);
  if (!samples) return Array(n).fill(0);
  const per = Math.max(1, Math.floor(samples / n));
  const raw: number[] = [];
  for (let b = 0; b < n; b++) {
    let max = 0;
    for (let i = b * per; i < Math.min(samples, (b + 1) * per); i++) max = Math.max(max, Math.abs(stdout.readInt16LE(i * 2)));
    raw.push(max);
  }
  const top = Math.max(...raw, 1);
  return raw.map((v) => Math.round((v / top) * 100) / 100);
}
