import { outsideAuth } from "./auth/context";
import { cancelJob } from "./comfy/tracker";
import { copyFile, dataPath, extOf, mediaKind, moveFile, removeFiles, uploadRel } from "./files";
import { UserError } from "./http";
import { newId } from "./ids";
import { refKeys, renumberRefs } from "./prompt-tags";
import { audioPeaks, makeThumb, probe } from "./media";
import * as repo from "./repo";
import type { Resource, Segment, Subject, Video } from "./types";
import { MOTION_DEFAULT } from "./video-settings";
import { MAX_REFS } from "./workflows/reference-inputs";
import { CANDIDATES, type CandidateKey } from "./workflows/voice-design";

export type UploadRef = { uploadId: string; filename: string };

export async function commitUploads(packId: string, uploads: UploadRef[]): Promise<Resource[]> {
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
      id, packId, type: kind, source: "upload", name: u.filename, status: "ready", file: rel, thumb,
      width: info.width, height: info.height, durationSec: kind === "image" ? null : info.durationSec,
      meta: info.width && info.height ? { size: `${info.width}×${info.height}` } : {},
    }));
  }
  return out;
}

/** 上传音色: a reference clip and its exact transcript, as a 音色 resource of the pack. */
export async function createVoiceFromUpload(packId: string, input: UploadRef & { name: string; text: string; lang?: string }): Promise<Resource> {
  if (!repo.getPack(packId)) throw new UserError("资源包不存在", 404);
  if (mediaKind(input.filename) !== "audio") throw new UserError("参考语音须为 WAV / MP3 / M4A / FLAC 音频");
  const id = newId("vo");
  const rel = `files/uploads/${id}${extOf(input.uploadId)}`;
  moveFile(uploadRel(input.uploadId), rel);
  const info = await probe(dataPath(rel)).catch(() => null);
  const d = info?.durationSec ?? 0;
  if (!info?.hasAudio || !(d > 0)) {
    removeFiles([rel]);
    throw new UserError("无法读取参考语音，请换一个音频文件");
  }
  const lang = input.lang ?? (/[㐀-鿿]/.test(input.text) ? "中文普通话" : "English");
  return repo.createResource({
    id, packId, type: "voice", source: "upload", name: input.name.trim(), status: "ready", file: rel, durationSec: d,
    meta: { text: input.text.trim(), lang, peaks: await audioPeaks(dataPath(rel), 48) },
  });
}

/**
 * Saves an AI 设计音色 candidate as a 音色 of the pack: its audio becomes the reference clip, the 试听文本 its transcript,
 * and the description (with the candidate's nudge) is kept as 音色描述. Several candidates of one job may be saved.
 */
export function saveDesignedVoice(jobId: string, input: { pick: CandidateKey; name: string; packId: string; bind?: { videoId: string; role: string } }): Resource {
  const job = repo.getJob(jobId);
  if (!job || job.kind !== "voice_design") throw new UserError("设计任务不存在", 404);
  const c = job.status === "success" ? job.meta.candidates?.find((x) => x.k === input.pick) : undefined;
  if (!c) throw new UserError("候选音色还没有生成好");
  if (!repo.getPack(input.packId)) throw new UserError("资源包不存在", 404);
  const bindTo = input.bind ? repo.getVideo(input.bind.videoId) : undefined;
  if (input.bind && !bindTo) throw new UserError("视频不存在", 404);
  const id = newId("vo");
  const rel = `files/uploads/${id}${extOf(c.file)}`;
  copyFile(c.file, rel);
  const nudge = CANDIDATES.find((x) => x.k === c.k)?.nudge ?? "";
  const voice = repo.createResource({
    id, packId: input.packId, type: "voice", source: "design", name: input.name.trim(), status: "ready", file: rel, durationSec: c.durationSec,
    meta: { text: job.meta.voiceText, lang: job.meta.voiceLang, voiceDesc: `${job.meta.voiceDesc ?? ""}${nudge}`, peaks: c.peaks },
  });
  if (bindTo) repo.updateVideo(bindTo.id, { voiceBind: { ...bindTo.voiceBind, [input.bind!.role]: voice.id } });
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

/** 全局主体 default name: the file name without extension, up to the first "_" (design: 阿离_正面.png → 阿离). */
export const subjectNameFrom = (file: string): string => file.replace(/\.[^.]+$/, "").replace(/_.*$/, "").trim() || file.replace(/\.[^.]+$/, "") || "未命名主体";

export function addSubject(videoId: string, resId: string): Subject {
  if (!repo.getVideo(videoId)) throw new UserError("视频不存在", 404);
  const r = repo.getResource(resId);
  if (!r) throw new UserError("资源不存在", 404);
  if (r.type !== "image") throw new UserError("主体只能是图片");
  if (r.status !== "ready") throw new UserError("图片仍在生成中");
  const list = repo.listSubjectsForVideo(videoId);
  if (list.some((s) => s.resId === resId)) throw new UserError("该图片已是主体");
  // Every 引用 segment takes the new subject too (design v27); an image already among its references moves over.
  const over = repo.listSegmentsForVideo(videoId).some((g) => g.mode === "ref" && list.length + 1 + g.refs.filter((x) => x !== resId).length > MAX_REFS);
  if (over) throw new UserError(`有引用片段将超过 ${MAX_REFS} 个引用（MiniMax H3 上限），请先减少其片段素材`);
  return repo.createSubject({ videoId, resId, name: subjectNameFrom(r.name), description: r.description });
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
  // 对白来源 (design 2026-10-24): 视频原生语音 takes the dubbing out of an 引用 segment's references, TTS 配音 puts it
  // back (when there is room).
  if (patch.voiceSrc && patch.voiceSrc !== seg.voiceSrc && !patch.refs && seg.dlgRes) {
    const refs = seg.refs.filter((r) => r !== seg.dlgRes);
    const room = repo.listSubjectsForVideo(seg.videoId).length + refs.length < MAX_REFS;
    if (patch.voiceSrc === "native") patch = { ...patch, refs };
    else if ((patch.mode ?? seg.mode) === "ref" && room && !seg.refs.includes(seg.dlgRes)) patch = { ...patch, refs: [...refs, seg.dlgRes] };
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
