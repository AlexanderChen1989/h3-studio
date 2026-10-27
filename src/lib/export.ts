import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { outsideAuth } from "./auth/context";
import { dimsLabel, type Dims } from "./dims";
import { finalDims, segSig } from "./video-settings";
import { dataPath, removeFiles } from "./files";
import { UserError } from "./http";
import { newId } from "./ids";
import { FFMPEG, probe } from "./media";
import * as repo from "./repo";
import type { ExportRun } from "./types";

export type Transition = "none" | "fade" | "fadewhite";
export const TRANSITION_SEC = 0.5;
export type ExportInput = { file: string; durationSec: number; hasAudio: boolean };
/**
 * 背景音乐 (2026-10-27): music that H3 generates together with the voices comes out noisy, so it is mixed in here: looped
 * to the cut, faded out at the end and ducked under the takes' own sound. `volume`: the music's gain, 0.05–1.
 */
export type ExportMusic = { file: string; volume: number };
const MUSIC_FADE_SEC = 2;

/** `fps`: the takes' frame rate (they share one; 48 after 插帧). */
export function exportPlan(inputs: ExportInput[], transition: Transition, dims: Dims, outAbs: string, fps = 24, music?: ExportMusic): { args: string[]; totalSec: number } {
  const T = transition === "none" || inputs.length < 2 ? 0 : TRANSITION_SEC;
  const f: string[] = [];
  inputs.forEach((x, i) => {
    const d = x.durationSec.toFixed(3);
    f.push(`[${i}:v]fps=${fps},scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease,pad=${dims.width}:${dims.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,trim=0:${d},setpts=PTS-STARTPTS[v${i}]`);
    f.push(x.hasAudio
      ? `[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${d},asetpts=PTS-STARTPTS[a${i}]`
      : `aevalsrc=0:c=stereo:s=48000:d=${d},aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
  });
  let v = "v0";
  let a = "a0";
  let total = inputs[0]?.durationSec ?? 0;
  if (T === 0) {
    total = inputs.reduce((s, x) => s + x.durationSec, 0);
    if (inputs.length > 1) {
      f.push(`${inputs.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${inputs.length}:v=1:a=1[vout][aout]`);
      v = "vout";
      a = "aout";
    }
  } else {
    for (let i = 1; i < inputs.length; i++) {
      f.push(`[${v}][v${i}]xfade=transition=${transition}:duration=${T}:offset=${(total - T).toFixed(3)}[vx${i}]`);
      f.push(`[${a}][a${i}]acrossfade=d=${T}[ax${i}]`);
      v = `vx${i}`;
      a = `ax${i}`;
      total += inputs[i].durationSec - T;
    }
  }
  const files = inputs.flatMap((x) => ["-i", x.file]);
  if (music) {
    const fade = Math.min(MUSIC_FADE_SEC, total / 2);
    files.push("-stream_loop", "-1", "-i", music.file);
    f.push(`[${a}]asplit=2[am][ak]`);
    f.push(`[${inputs.length}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${music.volume.toFixed(2)},atrim=0:${total.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=out:st=${(total - fade).toFixed(3)}:d=${fade.toFixed(3)}[bg]`);
    // The takes' sound keys the compressor: the music dips while someone speaks.
    f.push("[bg][ak]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=400[duck]");
    f.push("[am][duck]amix=inputs=2:duration=first:normalize=0[amix]");
    a = "amix";
  }
  const args = [
    "-y", "-v", "error", ...files, "-filter_complex", f.join(";"),
    "-map", `[${v}]`, "-map", `[${a}]`, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", String(fps),
    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-progress", "pipe:1", "-nostats", outAbs,
  ];
  return { args, totalSec: Math.round(total * 1000) / 1000 };
}

const stamp = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const safeName = (s: string) => s.replace(/[\s/\\:*?"<>|]+/g, "").slice(0, 40) || "video";

/** `music`: a ready 音频 resource in a pack the user can see, mixed under the cut at `volume`. */
export async function startExport(videoId: string, segmentIds: string[], transition: Transition, music?: { resId: string; volume: number }): Promise<ExportRun> {
  const video = repo.getVideo(videoId);
  if (!video) throw new UserError("视频不存在", 404);
  if (!segmentIds.length) throw new UserError("请至少勾选一个已完成片段");
  if (repo.listRecentExports().some((e) => e.videoId === videoId && e.status === "running")) throw new UserError("该视频正在导出", 409);
  const dims = { ...finalDims(video.ratio, video.res, video.refine) };
  const target = dimsLabel(dims);
  const order = repo.listSegmentsForVideo(videoId).map((s) => s.id);
  const segs = segmentIds.map((id) => {
    const s = repo.getSegment(id);
    if (!s || s.videoId !== videoId) throw new UserError("片段不属于该视频", 400);
    if (s.status !== "done" || !s.outputFile) throw new UserError(`片段「${s.name}」尚未完成`);
    if ((s.genBaseDims ?? s.genDims) !== target) throw new UserError(`片段「${s.name}」分辨率与视频全局设置不一致，请重新生成`);
    const index = order.indexOf(s.id);
    if ((s.genSig ?? segSig({}, s, index)) !== segSig(video, s, index)) throw new UserError(`片段「${s.name}」的 Motion / Refine 设置与视频不一致，请重新生成`);
    return s;
  });
  const bgm = music && repo.getResource(music.resId);
  if (music && (bgm?.type !== "audio" || bgm.status !== "ready" || !bgm.file)) throw new UserError("背景音乐须是资源包里已就绪的音频");
  // 插帧: takes at different frame rates are not stitched (24 fps ones would only repeat frames in a 48 fps cut).
  const rates = segs.map((s) => s.genFps ?? 24);
  if (new Set(rates).size > 1) {
    throw new UserError(`所选片段帧率不一致：${segs.map((s, i) => `「${s.name}」${rates[i]} fps`).join("，")}。请给其余片段也做插帧，或只选同一帧率的片段`);
  }
  const probed = await Promise.all(segs.map(async (s) => ({ s, info: await probe(dataPath(s.outputFile!)) })));
  const inputs = probed.map(({ s, info }) => ({ file: dataPath(s.outputFile!), durationSec: info.durationSec ?? s.durationSec, hasAudio: info.hasAudio }));
  // 后处理 (design v24): upscaled takes set the size; the others are scaled up to match.
  for (const { info } of probed) if (info.width && info.height && info.width * info.height > dims.width * dims.height) Object.assign(dims, { width: info.width, height: info.height });
  // The random part keeps the path unguessable (/api/files only asks for a session) and apart from a same-second export.
  const rel = `exports/${safeName(video.name)}_${stamp()}_${randomBytes(8).toString("hex")}.mp4`;
  fs.mkdirSync(path.dirname(dataPath(rel)), { recursive: true });
  const { args, totalSec } = exportPlan(inputs, transition, dims, dataPath(rel), rates[0], bgm?.file && music ? { file: dataPath(bgm.file), volume: Math.min(1, Math.max(0.05, music.volume)) } : undefined);
  const run = repo.createExport({ id: newId("ex"), videoId, status: "running", progress: 0, file: rel });
  // ffmpeg's callbacks are background work: they must not act as the requesting user (whose access may change meanwhile).
  outsideAuth(() => follow(run.id, rel, totalSec, spawn(FFMPEG, args)));
  return run;
}

/** The ffmpeg of each running export, so it can be cancelled; kept on globalThis like the tracker's state (dev reloads). */
const g = globalThis as unknown as { __h3vExportChildren?: Map<string, ChildProcessWithoutNullStreams> };
const children = (g.__h3vExportChildren ??= new Map());

function follow(runId: string, rel: string, totalSec: number, child: ChildProcessWithoutNullStreams): void {
  children.set(runId, child);
  let stderr = "";
  let last = 0;
  child.stderr.on("data", (d: Buffer) => { stderr = (stderr + d.toString()).slice(-4000); });
  child.stdout.on("data", (d: Buffer) => {
    const us = Number([...d.toString().matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1]);
    if (!us || Date.now() - last < 300) return;
    last = Date.now();
    repo.updateExport(runId, { progress: Math.min(99, Math.round((us / 1e6 / totalSec) * 100)) });
  });
  child.on("error", (e) => {
    children.delete(runId);
    repo.updateExport(runId, { status: "failed", error: `无法启动 ffmpeg：${e.message}` });
    removeFiles([rel]);
  });
  child.on("close", (code) => {
    children.delete(runId);
    if (code === null && repo.getExport(runId)?.status !== "running") return;
    if (code === 0) repo.updateExport(runId, { status: "done", progress: 100 });
    else {
      repo.updateExport(runId, { status: "failed", error: stderr.trim().split("\n").slice(-5).join("\n") || `ffmpeg 退出码 ${code}` });
      removeFiles([rel]);
    }
  });
}

/** 取消导出 (mobile round 3): marks the run cancelled first (so ffmpeg's close leaves it), then stops ffmpeg and drops the partial file. */
export function cancelExport(id: string): void {
  const run = repo.getExport(id);
  if (!run || !repo.getVideo(run.videoId)) throw new UserError("导出不存在", 404); // someone else's video reads as gone
  if (run.status !== "running") throw new UserError("导出已结束", 409);
  repo.updateExport(id, { status: "failed", error: "已取消" });
  children.get(id)?.kill("SIGKILL");
  children.delete(id);
  if (run.file) removeFiles([run.file]);
}

/** Called at server start: an export that was running when the process died can never finish. */
export function recoverInterruptedExports(): void {
  repo.failRunningExports("服务重启，导出中断");
}
