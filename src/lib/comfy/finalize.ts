import fs from "node:fs";
import path from "node:path";
import { dataPath, removeFiles } from "../files";
import { changeTempo, makeThumb, probe, remuxFaststart } from "../media";
import * as repo from "../repo";
import type { Job } from "../types";
import { outputFiles, type ComfyClient, type ComfyFileRef, type HistoryEntry } from "./client";

const VIDEO_RE = /\.(mp4|webm|mov)$/i;
const IMAGE_RE = /\.(png|jpe?g|webp)$/i;
const AUDIO_RE = /\.(flac|wav|mp3|ogg|m4a)$/i;

function pick(outs: ComfyFileRef[], re: RegExp, what: string): ComfyFileRef {
  const ref = outs.find((o) => re.test(o.filename));
  if (!ref) throw new Error(`ComfyUI 未返回${what}文件`);
  return ref;
}

export async function cleanupRemote(job: Job, outputs: ComfyFileRef[], client: ComfyClient): Promise<void> {
  const inputs = job.remoteInputs.map((name) => {
    const dir = path.posix.dirname(name);
    return { type: "input", subfolder: dir === "." ? "" : dir, filename: path.posix.basename(name) };
  });
  await client.cleanup([...inputs, ...outputs]);
  await client.deleteHistory(job.promptId);
}

async function finalizeSegment(job: Job, outs: ComfyFileRef[], client: ComfyClient): Promise<void> {
  const seg = repo.getSegment(job.targetId);
  if (!seg || seg.jobId !== job.id) return; // stale or deleted: keep the current take
  const ref = pick(outs, VIDEO_RE, "视频");
  const rel = `files/segments/${job.targetId}_${job.id}.mp4`;
  const thumbRel = `thumbs/${job.targetId}_${job.id}.jpg`;
  await client.download(ref, dataPath(rel));
  await remuxFaststart(dataPath(rel));
  const info = await probe(dataPath(rel));
  await makeThumb(dataPath(rel), dataPath(thumbRel), "video").catch(() => undefined);
  const now = repo.getSegment(job.targetId);
  if (!now || now.jobId !== job.id) return void removeFiles([rel, thumbRel]);
  const old = [now.outputFile, now.thumb].filter((f) => f && f !== rel && f !== thumbRel);
  repo.updateSegment(now.id, {
    status: "done", outputFile: rel, thumb: fs.existsSync(dataPath(thumbRel)) ? thumbRel : null,
    genRatio: job.meta.genRatio ?? null, genRes: job.meta.genRes ?? null,
    genDims: info.width && info.height ? `${info.width}×${info.height}` : job.meta.genDims ?? null,
    error: null, stopped: false,
  });
  removeFiles(old);
}

async function finalizeImage(job: Job, outs: ComfyFileRef[], client: ComfyClient): Promise<void> {
  const res = repo.getResource(job.targetId);
  if (!res || res.jobId !== job.id) return;
  const ref = pick(outs, IMAGE_RE, "图片");
  const rel = `files/gen/${res.id}${path.extname(ref.filename).toLowerCase()}`;
  const thumbRel = `thumbs/${res.id}.jpg`;
  await client.download(ref, dataPath(rel));
  const info = await probe(dataPath(rel));
  await makeThumb(dataPath(rel), dataPath(thumbRel), "image").catch(() => undefined);
  if (!repo.getResource(res.id)) return void removeFiles([rel, thumbRel]);
  repo.updateResource(res.id, {
    status: "ready", file: rel, thumb: fs.existsSync(dataPath(thumbRel)) ? thumbRel : null, width: info.width, height: info.height,
    meta: { ...res.meta, size: info.width && info.height ? `${info.width}×${info.height}` : res.meta.size },
  });
}

async function finalizeTts(job: Job, outs: ComfyFileRef[], client: ComfyClient): Promise<void> {
  const res = repo.getResource(job.targetId);
  if (!res || res.jobId !== job.id) return;
  const ref = pick(outs, AUDIO_RE, "音频");
  const ext = path.extname(ref.filename).toLowerCase();
  const rel = `files/gen/${res.id}${ext}`;
  const speed = job.meta.speed ?? 1;
  if (speed === 1) await client.download(ref, dataPath(rel));
  else {
    const raw = `files/gen/${res.id}_raw${ext}`;
    await client.download(ref, dataPath(raw));
    await changeTempo(dataPath(raw), dataPath(rel), speed);
    removeFiles([raw]);
  }
  const info = await probe(dataPath(rel));
  if (!repo.getResource(res.id)) return void removeFiles([rel]);
  repo.updateResource(res.id, { status: "ready", file: rel, durationSec: info.durationSec, name: res.name.endsWith(ext) ? res.name : `${res.name}${ext}` });
  repo.addVoiceUses(job.meta.voiceIds ?? []);
}

export async function finalizeJob(job: Job, entry: HistoryEntry, client: ComfyClient): Promise<void> {
  const outs = outputFiles(entry);
  if (job.kind === "segment") await finalizeSegment(job, outs, client);
  else if (job.kind === "image") await finalizeImage(job, outs, client);
  else await finalizeTts(job, outs, client);
  repo.updateJob(job.id, { status: "success", progress: 100, finishedAt: Date.now() });
  await cleanupRemote(job, outs, client);
}

export async function failJob(job: Job, message: string, client: ComfyClient): Promise<void> {
  repo.updateJob(job.id, { status: "error", error: message, finishedAt: Date.now() });
  if (job.kind === "segment") {
    const seg = repo.getSegment(job.targetId);
    if (seg?.jobId === job.id) repo.updateSegment(seg.id, { status: "failed", error: message });
  } else {
    const res = repo.getResource(job.targetId);
    if (res?.jobId === job.id) repo.updateResource(res.id, { status: "failed", meta: { ...res.meta, error: message } });
  }
  await cleanupRemote(job, [], client);
}

export async function cancelTargets(job: Job, client: ComfyClient): Promise<void> {
  repo.updateJob(job.id, { status: "cancelled", finishedAt: Date.now() });
  if (job.kind === "segment") {
    const seg = repo.getSegment(job.targetId);
    if (seg?.jobId === job.id) repo.updateSegment(seg.id, seg.outputFile ? { status: "done" } : { status: "draft", stopped: true });
  } else {
    const res = repo.getResource(job.targetId);
    if (res?.jobId === job.id) {
      removeFiles([res.file, res.thumb]);
      repo.deleteResource(res.id);
    }
  }
  await cleanupRemote(job, [], client);
}
