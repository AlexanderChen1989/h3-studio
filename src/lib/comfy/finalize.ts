import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { atomically } from "../db";
import { dataPath, removeFiles, VOICE_DESIGN_DIR } from "../files";
import { dlog } from "../log";
import { audioPeaks, makeThumb, probe, remuxFaststart } from "../media";
import * as repo from "../repo";
import type { Job, VoiceCandidate } from "../types";
import { CANDIDATES } from "../workflows/voice-design";
import { outputFiles, type ComfyClient, type ComfyFileRef, type HistoryEntry } from "./client";

const VIDEO_RE = /\.(mp4|webm|mov)$/i;
const IMAGE_RE = /\.(png|jpe?g|webp)$/i;
const AUDIO_RE = /\.(flac|wav|mp3|ogg|m4a)$/i;

/**
 * Downloaded files plus the target write that publishes them, and what the result costs its owner (design v29: video
 * seconds or one image; TTS is free); null when the job is stale and its result is discarded. `commit` says whether it kept
 * the result: only a kept result is charged.
 */
type Prepared = { files: string[]; commit: () => boolean; usage?: { kind: "video" | "image"; amount: number } } | null;
/**
 * Each finalize downloads to names of its own: a second one of the same job (two platforms on one data dir, as an
 * orphaned dev server did on 2026-10-27) then only drops its own copies when it loses, never the take the winner kept.
 */
const attempt = (): string => randomBytes(3).toString("hex");

/** A commit that finds its target gone drops the downloaded files and reports that nothing was kept. */
const discard = (files: string[]): false => (removeFiles(files), false);

function pick(outs: ComfyFileRef[], re: RegExp, what: string): ComfyFileRef {
  const ref = outs.find((o) => re.test(o.filename));
  if (!ref) throw new Error(`ComfyUI 未返回${what}文件`);
  return ref;
}

async function fetchTo(client: ComfyClient, ref: ComfyFileRef, rel: string): Promise<void> {
  try {
    await client.download(ref, dataPath(rel));
  } catch (e) {
    removeFiles([rel]);
    throw e;
  }
}

export async function cleanupRemote(job: Job, outputs: ComfyFileRef[], client: ComfyClient): Promise<void> {
  const inputs = job.remoteInputs.map((name) => {
    const dir = path.posix.dirname(name);
    return { type: "input", subfolder: dir === "." ? "" : dir, filename: path.posix.basename(name) };
  });
  await client.cleanup([...inputs, ...outputs]);
  await client.deleteHistory(job.promptId);
}

/**
 * A segment may have several generations queued (each 生成 queues one, as in ComfyUI): it stays "running" until the
 * last of them ends, and each one that finishes becomes a take.
 */
const othersRunning = (job: Job): boolean => repo.listActiveJobs().some((j) => j.kind === "segment" && j.targetId === job.targetId && j.id !== job.id);

async function prepareSegment(job: Job, outs: ComfyFileRef[], client: ComfyClient): Promise<Prepared> {
  if (!repo.getSegment(job.targetId)) return null; // deleted meanwhile
  const ref = pick(outs, VIDEO_RE, "视频");
  const a = attempt();
  const rel = `files/segments/${job.targetId}_${job.id}_${a}.mp4`;
  const thumbRel = `thumbs/${job.targetId}_${job.id}_${a}.jpg`;
  await fetchTo(client, ref, rel);
  try {
    await remuxFaststart(dataPath(rel));
    const info = await probe(dataPath(rel));
    await makeThumb(dataPath(rel), dataPath(thumbRel), "video").catch(() => undefined);
    return {
      files: [rel, thumbRel],
      usage: { kind: "video", amount: job.meta.durationSec ?? Math.round(info.durationSec ?? 0) },
      commit: () => {
        const now = repo.getSegment(job.targetId);
        if (!now) return discard([rel, thumbRel]);
        // 历史片段: every success is kept as a take (older takes stay on disk) and becomes the one used for export.
        const m = job.meta;
        const take = repo.createTake({
          segmentId: now.id, jobId: job.id, file: rel, thumb: fs.existsSync(dataPath(thumbRel)) ? thumbRel : null,
          prompt: m.prompt ?? now.prompt, sentPrompt: m.sentPrompt ?? null, mode: m.mode ?? now.mode, model: m.model ?? now.model, durationSec: m.durationSec ?? now.durationSec,
          genRatio: m.genRatio ?? null, genRes: m.genRes ?? null,
          genDims: info.width && info.height ? `${info.width}×${info.height}` : m.genDims ?? null, genSig: m.genSig ?? null,
          seed: m.seed ?? now.seed, createdAt: Date.now(), paramSig: m.paramSig ?? null,
          workflowName: job.workflowName, recipe: m.recipe ?? null, workflowGraph: repo.workflowGraphFor(job.id),
        });
        repo.pickTake(now.id, take.id);
        repo.updateSegment(now.id, { status: othersRunning(job) ? "running" : "done", stopped: false, error: null });
        return true;
      },
    };
  } catch (e) {
    removeFiles([rel, thumbRel]);
    throw e;
  }
}

/** 后处理 (design v24): the upscaled video joins the segment's takes; it is used for export unless another take was picked meanwhile. */
async function preparePost(job: Job, outs: ComfyFileRef[], client: ComfyClient): Promise<Prepared> {
  const source = job.meta.sourceTakeId ? repo.getTake(job.meta.sourceTakeId) : undefined;
  if (!source || !repo.getSegment(source.segmentId)) return null;
  const ref = pick(outs, VIDEO_RE, "视频");
  const a = attempt();
  const rel = `files/segments/${source.segmentId}_${job.id}_${a}.mp4`;
  const thumbRel = `thumbs/${source.segmentId}_${job.id}_${a}.jpg`;
  await fetchTo(client, ref, rel);
  try {
    await remuxFaststart(dataPath(rel));
    const info = await probe(dataPath(rel));
    await makeThumb(dataPath(rel), dataPath(thumbRel), "video").catch(() => undefined);
    return {
      files: [rel, thumbRel],
      usage: { kind: "video", amount: source.durationSec },
      commit: () => {
        const now = repo.getSegment(source.segmentId);
        if (!now) return discard([rel, thumbRel]);
        const take = repo.createTake({
          segmentId: now.id, jobId: job.id, file: rel, thumb: fs.existsSync(dataPath(thumbRel)) ? thumbRel : null,
          prompt: source.prompt, sentPrompt: source.sentPrompt, mode: source.mode, model: source.model, durationSec: source.durationSec, genRatio: source.genRatio, genRes: source.genRes,
          genDims: info.width && info.height ? `${info.width}×${info.height}` : job.meta.genDims ?? null, genSig: source.genSig, seed: source.seed,
          createdAt: Date.now(), post: job.meta.post ?? null, sourceTakeId: source.id, baseDims: source.baseDims ?? source.genDims, fps: job.meta.fps ?? source.fps,
          paramSig: source.paramSig, workflowName: job.workflowName, workflowGraph: repo.workflowGraphFor(job.id),
        });
        if (now.takeId === source.id) repo.pickTake(now.id, take.id);
        return true;
      },
    };
  } catch (e) {
    removeFiles([rel, thumbRel]);
    throw e;
  }
}

async function prepareImage(job: Job, outs: ComfyFileRef[], client: ComfyClient): Promise<Prepared> {
  const res = repo.getResource(job.targetId);
  if (!res || res.jobId !== job.id) return null;
  const ref = pick(outs, IMAGE_RE, "图片");
  const a = attempt();
  const rel = `files/gen/${res.id}_${a}${path.extname(ref.filename).toLowerCase()}`;
  const thumbRel = `thumbs/${res.id}_${a}.jpg`;
  await fetchTo(client, ref, rel);
  try {
    const info = await probe(dataPath(rel));
    await makeThumb(dataPath(rel), dataPath(thumbRel), "image").catch(() => undefined);
    return {
      files: [rel, thumbRel],
      usage: { kind: "image", amount: 1 },
      commit: () => {
        const now = repo.getResource(res.id);
        if (!now) return discard([rel, thumbRel]);
        repo.updateResource(res.id, {
          status: "ready", file: rel, thumb: fs.existsSync(dataPath(thumbRel)) ? thumbRel : null, width: info.width, height: info.height,
          meta: { ...now.meta, size: info.width && info.height ? `${info.width}×${info.height}` : now.meta.size },
        });
        return true;
      },
    };
  } catch (e) {
    removeFiles([rel, thumbRel]);
    throw e;
  }
}

/** AI 设计音色: each candidate's audio, its length and waveform, kept on the job until one is saved as a 音色. */
async function prepareVoiceDesign(job: Job, outs: ComfyFileRef[], client: ComfyClient): Promise<Prepared> {
  const files: string[] = [];
  const candidates: VoiceCandidate[] = [];
  const a = attempt();
  try {
    for (const { k, note } of CANDIDATES) {
      const ref = outs.find((o) => AUDIO_RE.test(o.filename) && o.filename.includes(`${job.id}_${k}_`));
      if (!ref) continue;
      const rel = `${VOICE_DESIGN_DIR}/${job.id}/${k}_${a}${path.extname(ref.filename).toLowerCase()}`;
      await fetchTo(client, ref, rel);
      files.push(rel);
      const info = await probe(dataPath(rel));
      candidates.push({ k, note, file: rel, durationSec: info.durationSec ?? 0, peaks: await audioPeaks(dataPath(rel), 40) });
    }
  } catch (e) {
    removeFiles(files);
    throw e;
  }
  if (!candidates.length) throw new Error("ComfyUI 未返回候选音色");
  return { files, commit: () => (repo.updateJob(job.id, { meta: { ...job.meta, candidates } }), true) };
}

/** Downloads and post-processes outputs, then claims the job once; a job that stopped meanwhile discards them. */
export async function finalizeJob(job: Job, entry: HistoryEntry, client: ComfyClient): Promise<void> {
  const outs = outputFiles(entry);
  dlog("job", `${job.id} outputs: ${outs.map((o) => o.filename).join(", ") || "(none)"}`);
  // TTS jobs (语音合成, removed 2026-10-25) can no longer be queued; one finishing anyway keeps nothing.
  const prepare = { segment: prepareSegment, post: preparePost, image: prepareImage, tts: async () => null, voice_design: prepareVoiceDesign }[job.kind];
  const prepared = await prepare(job, outs, client);
  const won = atomically(() => {
    if (!repo.transitionJob(job.id, { status: "success", progress: 100, finishedAt: Date.now() })) return false;
    const kept = prepared?.commit() ?? false;
    if (kept && prepared?.usage && job.ownerId) repo.recordUsage({ userId: job.ownerId, jobId: job.id, ...prepared.usage });
    return true;
  });
  if (!won) return void removeFiles(prepared?.files ?? []);
  repo.pruneWorkflowGraphs(); // a job that kept nothing
  await cleanupRemote(job, outs, client);
}

export async function failJob(job: Job, message: string, client: ComfyClient): Promise<void> {
  if (!repo.transitionJob(job.id, { status: "error", error: message, finishedAt: Date.now() })) return;
  if (job.kind === "segment") {
    const seg = repo.getSegment(job.targetId);
    // A failed re-roll keeps the previous take playable and exportable; the error is shown alongside it.
    if (seg) repo.updateSegment(seg.id, othersRunning(job) ? { error: message } : seg.outputFile ? { status: "done", error: message } : { status: "failed", error: message });
  } else if (job.kind !== "post") { // a failed 后处理 leaves the segment and its takes as they were
    const res = repo.getResource(job.targetId);
    if (res?.jobId === job.id) repo.updateResource(res.id, { status: "failed", meta: { ...res.meta, error: message } });
  }
  repo.pruneWorkflowGraphs();
  await cleanupRemote(job, [], client);
}

export async function cancelTargets(job: Job, client: ComfyClient): Promise<void> {
  if (!repo.transitionJob(job.id, { status: "cancelled", finishedAt: Date.now() })) return;
  if (job.kind === "segment") {
    const seg = repo.getSegment(job.targetId);
    if (seg && !othersRunning(job)) repo.updateSegment(seg.id, seg.outputFile ? { status: "done" } : { status: "draft", stopped: true });
  } else if (job.kind !== "post") {
    const res = repo.getResource(job.targetId);
    if (res?.jobId === job.id) {
      removeFiles([res.file, res.thumb]);
      repo.deleteResource(res.id);
    }
  }
  repo.pruneWorkflowGraphs();
  await cleanupRemote(job, [], client);
}
