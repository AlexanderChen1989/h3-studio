import { outsideAuth } from "./auth/context";
import { cancelJob } from "./comfy/tracker";
import { copyFile, dataPath, extOf, mediaKind, moveFile, removeFiles, uploadRel } from "./files";
import { UserError } from "./http";
import { newId } from "./ids";
import { refKeys, renumberRefs } from "./prompt-tags";
import { audioPeaks, makeThumb, probe, toWav } from "./media";
import * as repo from "./repo";
import type { Resource, Segment, Video } from "./types";
import { MOTION_DEFAULT } from "./video-settings";
import { MAX_REFS } from "./workflows/reference-inputs";
import { CANDIDATES, type CandidateKey } from "./workflows/voice-design";

export type UploadRef = { uploadId: string; filename: string };

export async function commitUploads(packId: string, uploads: (UploadRef & { source?: "upload" | "camera" })[]): Promise<Resource[]> {
  if (!repo.getPack(packId)) throw new UserError("资源包不存在", 404);
  const out: Resource[] = [];
  for (const u of uploads) {
    const kind = mediaKind(u.filename);
    if (!kind) throw new UserError(`不支持的文件类型：${u.filename}`);
    const id = newId("rs");
    const rel = `files/uploads/${id}${extOf(u.uploadId)}`;
    moveFile(uploadRel(u.uploadId), rel);
    const info = await probe(dataPath(rel)).catch(() => null);
    if (!info || (kind === "audio" ? !info.hasAudio : !info.hasVideo)) {
      removeFiles([rel]);
      throw new UserError(`无法读取媒体文件：${u.filename}`);
    }
    let thumb: string | null = null;
    if (kind !== "audio") {
      thumb = `thumbs/${id}.jpg`;
      await makeThumb(dataPath(rel), dataPath(thumb), kind).catch(() => { thumb = null; });
    }
    out.push(repo.createResource({
      id, packId, type: kind, source: u.source ?? "upload", name: u.filename, status: "ready", file: rel, thumb,
      width: info.width, height: info.height, durationSec: kind === "image" ? null : info.durationSec,
      meta: info.width && info.height ? { size: `${info.width}×${info.height}` } : {},
    }));
  }
  return out;
}

/** Formats a 音色 is kept in as uploaded; anything else is converted to WAV. */
const VOICE_EXT = new Set([".wav", ".mp3", ".m4a", ".flac"]);

/**
 * 上传音色: a reference clip as a 音色 resource of the pack, with its 音色描述 (written into H3 prompts, design
 * 2026-10-25) and, optionally, what the clip says. Any clip with sound and no picture will do (a phone records WebM /
 * Ogg / M4A, 2026-10-26); those not in VOICE_EXT are kept as WAV.
 */
export async function createVoiceFromUpload(packId: string, input: UploadRef & { name: string; desc: string; text?: string; lang?: string; source?: "upload" | "record" }): Promise<Resource> {
  if (!input.desc.trim()) throw new UserError("请填写音色描述");
  if (!repo.getPack(packId)) throw new UserError("资源包不存在", 404);
  if (!mediaKind(input.filename)) throw new UserError("参考语音须为音频文件");
  const id = newId("vo");
  const ext = extOf(input.uploadId);
  let rel = `files/uploads/${id}${ext}`;
  moveFile(uploadRel(input.uploadId), rel);
  let info = await probe(dataPath(rel)).catch(() => null);
  // An audio file's picture stream is its cover art; only a video file's is a picture.
  if (info?.hasVideo && mediaKind(input.filename) === "video") {
    removeFiles([rel]);
    throw new UserError("参考语音须为纯音频（不能带画面）");
  }
  if (info?.hasAudio && !VOICE_EXT.has(ext)) {
    const wav = `files/uploads/${id}.wav`;
    try {
      await toWav(dataPath(rel), dataPath(wav));
    } catch {
      removeFiles([rel, wav]);
      throw new UserError("无法读取参考语音，请换一个音频文件");
    }
    removeFiles([rel]);
    rel = wav;
    info = await probe(dataPath(rel)).catch(() => null);
  }
  const d = info?.durationSec ?? 0;
  if (!info?.hasAudio || !(d > 0)) {
    removeFiles([rel]);
    throw new UserError("无法读取参考语音，请换一个音频文件");
  }
  const text = input.text?.trim() ?? "";
  const lang = input.lang ?? (!text || /[㐀-鿿]/.test(text) ? "中文普通话" : "English");
  const voice = repo.createResource({
    id, packId, type: "voice", source: input.source ?? "upload", name: input.name.trim(), status: "ready", file: rel, durationSec: d,
    meta: { ...(text ? { text } : {}), lang, peaks: await audioPeaks(dataPath(rel), 48) },
  });
  return repo.updateResource(voice.id, { description: input.desc.trim() })!;
}

/**
 * Saves an AI 设计音色 candidate as a 音色 of the pack: its audio becomes the reference clip and the 试听文本 its
 * transcript; `desc` is its 音色描述 (written into H3 prompts). Several candidates of one job may be saved. `bind`: the
 * 引用 picture it was designed for (图片音色), which then speaks with it.
 */
export function saveDesignedVoice(jobId: string, input: { pick: CandidateKey; name: string; packId: string; desc: string; bind?: { segmentId: string; resId: string } }): Resource {
  const job = repo.getJob(jobId);
  if (!job || job.kind !== "voice_design") throw new UserError("设计任务不存在", 404);
  const c = job.status === "success" ? job.meta.candidates?.find((x) => x.k === input.pick) : undefined;
  if (!c) throw new UserError("候选音色还没有生成好");
  if (!input.desc.trim()) throw new UserError("请填写音色描述");
  if (!repo.getPack(input.packId)) throw new UserError("资源包不存在", 404);
  const seg = input.bind ? repo.getSegment(input.bind.segmentId) : undefined;
  if (input.bind && !seg) throw new UserError("片段不存在", 404);
  const id = newId("vo");
  const rel = `files/uploads/${id}${extOf(c.file)}`;
  copyFile(c.file, rel);
  const nudge = CANDIDATES.find((x) => x.k === c.k)?.nudge ?? "";
  repo.createResource({
    id, packId: input.packId, type: "voice", source: "design", name: input.name.trim(), status: "ready", file: rel, durationSec: c.durationSec,
    meta: { text: job.meta.voiceText, lang: job.meta.voiceLang, voiceDesc: `${job.meta.voiceDesc ?? ""}${nudge}`, peaks: c.peaks },
  });
  const voice = repo.updateResource(id, { description: input.desc.trim() })!;
  if (seg && input.bind) patchSegment(seg.id, { refVoice: { ...seg.refVoice, [input.bind.resId]: voice.id } });
  return voice;
}

/**
 * Stops every active job writing into `targetId`, which the caller may delete — also one another user (an admin)
 * started, which the caller cannot see; so it runs outside the request.
 */
async function stopJobsFor(targetId: string): Promise<void> {
  await outsideAuth(async () => {
    for (const j of repo.listActiveJobs().filter((x) => x.targetId === targetId)) await cancelJob(j.id);
  });
}

export async function removeResource(id: string): Promise<void> {
  const r = repo.getResource(id);
  if (!r) throw new UserError("资源不存在", 404);
  if (r.status === "generating") await stopJobsFor(id);
  if (repo.getResource(id)) {
    removeFiles([r.file, r.thumb]);
    repo.deleteResource(id);
  }
}

/** 批量删除: like removeResource for each id (cancels generation, removes files, unlinks segments and subjects). */
export async function removeResources(ids: string[]): Promise<number> {
  let deleted = 0;
  for (const id of new Set(ids)) {
    if (!repo.getResource(id)) continue;
    await removeResource(id);
    deleted++;
  }
  return deleted;
}

export async function removeSegment(id: string): Promise<void> {
  const s = repo.getSegment(id);
  if (!s) throw new UserError("片段不存在", 404);
  await stopJobsFor(id); // its generation, or a 后处理 (which leaves the segment "done")
  const now = repo.getSegment(id);
  removeFiles([now?.outputFile, now?.thumb, ...repo.listTakesForSegment(id).flatMap((t) => [t.file, t.thumb])]);
  repo.deleteSegment(id);
  repo.pruneWorkflowGraphs(); // its takes' graphs
}

export async function removeVideo(id: string): Promise<void> {
  if (!repo.getVideo(id)) throw new UserError("视频不存在", 404);
  for (const s of repo.listSegmentsForVideo(id)) await removeSegment(s.id);
  repo.deleteVideo(id);
}

export async function removePack(id: string): Promise<void> {
  if (!repo.getPack(id)) throw new UserError("资源包不存在", 404);
  for (const r of repo.listPackResources(id)) await removeResource(r.id);
  repo.deletePack(id);
}

export function createVideoWithDefaults(): { video: Video; segment: Segment } {
  const s = repo.currentConfig();
  const video = repo.createVideo({ name: "未命名视频", ratio: s.defRatio, res: s.defRes });
  return { video, segment: addSegmentWithDefaults(video.id) };
}

export function addSegmentWithDefaults(videoId: string): Segment {
  if (!repo.getVideo(videoId)) throw new UserError("视频不存在", 404);
  const s = repo.currentConfig();
  return repo.createSegment({ videoId, mode: s.defMode, model: s.defVideoModel, durationSec: s.defDur });
}

/** rewriteCurrent: 采用 / 仍用当前改写稿 — the rewrite is taken as written for the segment's current materials. */
type RewriteEdit = { rewriteText?: string; rewriteUse?: "orig" | "rw"; rewriteCurrent?: boolean };

/** Segment edits with the 全局主体 rules: a 引用 segment's references share H3's MAX_REFS slots with all of the video's subjects. */
export function patchSegment(id: string, patch: Partial<Omit<Segment, "id" | "videoId">>, opts: RewriteEdit = {}): Segment {
  const seg = repo.getSegment(id);
  if (!seg) throw new UserError("片段不存在", 404);
  if (opts.rewriteText !== undefined || opts.rewriteUse || opts.rewriteCurrent) {
    let rw = patch.rewrite === undefined ? seg.rewrite : patch.rewrite;
    // A result pasted from any LLM (复制改写指令) becomes the rewrite when there is none yet. Editing one keeps what it
    // was written for: it still describes those materials.
    if (opts.rewriteText !== undefined) {
      if (rw) rw = { ...rw, text: opts.rewriteText };
      else if (opts.rewriteText.trim()) rw = { text: opts.rewriteText, model: "手动", meta: "手动粘贴", warnings: [], use: "orig", inputs: repo.segmentRewriteInputs(seg) };
    }
    if (opts.rewriteUse || opts.rewriteCurrent) {
      if (!rw) throw new UserError("还没有改写结果");
      if (opts.rewriteUse) rw = { ...rw, use: opts.rewriteUse };
      if (opts.rewriteCurrent) rw = { ...rw, inputs: repo.segmentRewriteInputs(seg) };
    }
    if (rw !== seg.rewrite) patch = { ...patch, rewrite: rw };
  }
  // Switching mode turns Motion back to its default (off); turning it on afterwards makes the connection lead.
  if (patch.mode && patch.mode !== seg.mode && patch.motion === undefined) patch = { ...patch, motion: MOTION_DEFAULT };
  // 图片音色 (design 2026-10-25): a picture's 音色 goes with the picture, and only a 引用 picture can have one.
  if (patch.refs && patch.refVoice === undefined) patch = { ...patch, refVoice: Object.fromEntries(Object.entries(seg.refVoice).filter(([r]) => patch.refs!.includes(r))) };
  if (patch.refVoice) {
    const refs = patch.refs ?? seg.refs;
    for (const [r, v] of Object.entries(patch.refVoice)) {
      if (!refs.includes(r) || repo.getResource(r)?.type !== "image") throw new UserError("只有引用素材里的图片可以选择音色");
      if (repo.getResource(v)?.type !== "voice" && v !== seg.refVoice[r]) throw new UserError("只能选择音色");
    }
  }
  if (patch.refs) {
    const own = (patch.mode ?? seg.mode) === "ref" ? repo.listSubjectsForVideo(seg.videoId) : [];
    if (own.length + patch.refs.length > MAX_REFS) throw new UserError(`MiniMax H3 最多 ${MAX_REFS} 个引用（全局主体 + 片段素材）`);
    if (patch.refs.some((r) => own.some((j) => j.resId === r))) throw new UserError("同一图片不能既是全局主体又是片段素材");
    // 增删时自动重排 (design v19): the prompt's @N follow their reference unless the patch sets the prompt itself.
    if (patch.prompt === undefined) {
      const ids = own.map((j) => j.id);
      const prompt = renumberRefs(seg.prompt, refKeys(ids, seg.refs), refKeys(ids, patch.refs));
      if (prompt !== seg.prompt) patch = { ...patch, prompt };
    }
  }
  return repo.updateSegment(id, patch)!;
}
