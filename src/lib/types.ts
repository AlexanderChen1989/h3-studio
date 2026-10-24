import type { Ratio, Res } from "./dims";
import type { SegmentMode, VideoModel } from "./labels";
import type { Features, Workflows } from "./recipes";
import type { MotionCfg, RefineCfg } from "./video-settings";
export type { SegmentMode, VideoModel };

export type ResourceType = "image" | "video" | "audio" | "voice";
/** design: AI 设计音色 (Drama 3). */
export type ResourceSource = "upload" | "comfy" | "tts" | "design";
export type ResourceStatus = "ready" | "generating" | "failed";
export type ResourceMeta = {
  workflow?: string; prompt?: string; seed?: number; size?: string; refIds?: string[];
  voiceIds?: string[]; voiceNames?: string; text?: string; speed?: number; error?: string; originalName?: string;
  /** 图片超分 (design v25): the image this one was upscaled from; listed right after it. */
  upscaleOf?: string;
  /** 音色: `text` is the reference clip's exact transcript; its language, AI 设计音色's description, waveform peaks (0–1). */
  lang?: string; voiceDesc?: string; peaks?: number[];
};
/** 账号 (design v29); the password hash never leaves the repo. */
export type Role = "admin" | "user";
export type UserStatus = "active" | "invited" | "disabled";
export type User = {
  id: string; name: string; email: string; role: Role; status: UserStatus; mustChangePassword: boolean;
  quotaVideoSec: number; quotaImages: number; createdAt: number; lastLoginAt: number | null;
};
/** `ownerId`: who made it (design v29); null for content from before accounts that no admin has claimed yet. */
export type Pack = { id: string; name: string; description: string; ownerId: string | null; createdAt: number };
export type Resource = {
  id: string; packId: string; type: ResourceType; source: ResourceSource; name: string;
  file: string | null; thumb: string | null; width: number | null; height: number | null; durationSec: number | null;
  status: ResourceStatus; meta: ResourceMeta; jobId: string | null; createdAt: number;
  /** 图片描述 (design v16): identity notes, copied into a 全局主体 when one is added. */
  description: string;
};
/** `voiceBind`: 角色音色 (design 2026-10-24), each dialogue role's 音色 resource id, shared by the video's segments. */
export type Video = { id: string; name: string; ratio: Ratio; res: Res; ownerId: string | null; createdAt: number; packIds: string[]; motion: MotionCfg; refine: RefineCfg; voiceBind: Record<string, string> };
/** How a 对白 line is delivered (2026-10-24): AI 改写 picks it from the scene, the 对白 panel changes it. */
export type Emotion = "中性" | "高兴" | "悲伤" | "愤怒" | "惊讶" | "恐惧" | "厌恶";
export type Pace = "慢" | "正常" | "快";
/**
 * A line of a segment's 对白 · TTS: who says it (a role, bound to a 音色 per video) and the words; its 情绪 and 语速
 * (absent: 中性, 正常), and `by`, who set them — AI 改写 leaves the ones set in the panel ("user") alone.
 */
export type DialogueLine = { id: string; who: string; text: string; emo?: Emotion; pace?: Pace; by?: "ai" | "user" };
export type SegmentStatus = "draft" | "running" | "done" | "failed";
export type SegmentRewrite = {
  text: string; model: string; meta: string; warnings: string[]; use: "orig" | "rw";
  /** rewriteInputs() of the materials it was written for; absent on rewrites from before it was recorded. */
  inputs?: string;
};
export type Segment = {
  id: string; videoId: string; position: number; name: string; mode: SegmentMode; model: VideoModel;
  durationSec: number; prompt: string; rewrite: SegmentRewrite | null;
  firstRes: string | null; lastRes: string | null; refs: string[];
  status: SegmentStatus; stopped: boolean; outputFile: string | null; thumb: string | null;
  faceFix: boolean; sharpen: boolean; motion: boolean; genRatio: Ratio | null; genRes: Res | null; genDims: string | null; genSig: string | null; error: string | null; jobId: string | null; seed: number | null;
  /** 历史片段: the picked take; outputFile … genSig are a copy of it. */
  takeId: string | null;
  /** Retired per-segment 全局主体 ticks: since design v27 every 引用 segment uses all of its video's subjects. */
  subj: string[];
  /** 后处理 (design v24): copies of the picked take's post tag and generated size. */
  genPost: string | null; genBaseDims: string | null;
  /** 插帧: the picked take's frame rate; null on segments from before it (24). */
  genFps: number | null;
  /** 对白 · TTS: the lines, and the dialogue audio last synthesized from them (fused into generation). */
  dlg: DialogueLine[]; dlgRes: string | null;
  /** 对白来源: TTS 配音 (the dubbing above), or 视频原生语音 (H3 voices the lines as it generates; the dubbing is unused). */
  voiceSrc: VoiceSrc;
};
export type VoiceSrc = "tts" | "native";
/** 全局主体 (design v15): a video-wide character / prop reference. */
export type Subject = { id: string; videoId: string; resId: string; position: number; name: string; description: string; createdAt: number };
/** One successful generation of a segment (历史片段, design v11). */
export type Take = {
  id: string; segmentId: string; jobId: string | null; file: string; thumb: string | null; prompt: string;
  mode: SegmentMode; model: VideoModel; durationSec: number;
  genRatio: Ratio | null; genRes: Res | null; genDims: string | null; genSig: string | null; seed: number | null; createdAt: number;
  /** 后处理 (design v24): e.g. "SeedVR2 ×2", the take it was made from, and the size it was generated at (vs the video). */
  post: string | null; sourceTakeId: string | null; baseDims: string | null;
  /** 24 as H3 generates, 48 after 插帧. */
  fps: number;
  /** 实际发送: the prompt ComfyUI got; null for takes made before it was recorded. */
  sentPrompt: string | null;
};
/** voice_design: AI 设计音色, whose candidates wait on the job until one is saved as a 音色. */
export type JobKind = "segment" | "image" | "tts" | "post" | "voice_design";
export type VoiceCandidate = { k: "A" | "B" | "C"; note: string; file: string; durationSec: number; peaks: number[] };
export type JobStatus = "queued" | "running" | "success" | "error" | "cancelled";
export type JobMeta = {
  genRatio?: Ratio; genRes?: Res; genDims?: string; genSig?: string; motionFrom?: string; voiceIds?: string[]; speed?: number;
  /** TTS jobs: each line's tempo (语速), applied when its audio is levelled and joined; absent on jobs saving one file. */
  tempos?: number[];
  /** Segment jobs: what the take is generated with (the prompt is the AI 改写 text when that is used). */
  prompt?: string; seed?: number;
  /** Segment jobs: the prompt as ComfyUI got it (实际发送). */
  sentPrompt?: string; mode?: SegmentMode; model?: VideoModel; durationSec?: number;
  /** 后处理 jobs: the take being upscaled and the tag its result carries. */
  sourceTakeId?: string; post?: string;
  /** 后处理 jobs: the frame rate of the take they make (48 after 插帧). */
  fps?: number;
  /** The machine's RAM and its lowest free RAM while the job ran (bytes), as its ComfyUI reported them. */
  mem?: { total: number; minFree: number };
  /** AI 设计音色: the description, 试听文本 and language asked for, and the candidates once they are made. */
  voiceDesc?: string; voiceText?: string; voiceLang?: string; candidates?: VoiceCandidate[];
};
export type Job = {
  id: string; kind: JobKind; targetId: string; promptId: string; status: JobStatus; progress: number;
  samplerNode: string | null; workflowName: string; label: string; whereLabel: string;
  remoteInputs: string[]; meta: JobMeta; error: string | null; ownerId: string | null;
  /** The ComfyUI the job was sent to (its submitter's at the time); null for jobs from before per-user ComfyUI. */
  comfyUrl: string | null;
  createdAt: number; startedAt: number | null; finishedAt: number | null;
};
export type ExportStatus = "running" | "done" | "failed";
export type ExportRun = { id: string; videoId: string; status: ExportStatus; progress: number; file: string | null; error: string | null; createdAt: number };
export type LlmModel = { id: string; name: string; provider: string; endpoint: string; key: string };
/**
 * One person's workbench config (design v29), and the template new users copy: recipes, module switches, the rewrite
 * models, the ComfyUI their jobs go to, and the defaults for new videos and segments.
 */
export type UserConfig = {
  workflows: Workflows; features: Features;
  defRatio: Ratio; defRes: Res; defMode: SegmentMode; defDur: number; defVideoModel: VideoModel;
  rwModel: string; autoUseRw: boolean; ttsSpeed: number; models: LlmModel[]; comfyUrl: string;
};
/** Metadata of the latest live preview; the bytes are served by /api/jobs/[id]/preview. */
export type PreviewInfo = { mime: string; w: number; h: number; step: number; total: number; at: number };
export type ActiveJob = Job & { queuePos: number | null; preview?: PreviewInfo | null };
export type AppState = {
  /** The signed-in user (design v29). */
  me: User | null;
  /** What the signed-in user's successful work used this month (design v29 额度). */
  usage: { videoSec: number; images: number };
  /** 查看范围: "me", or for an admin "all" or a user id; `owners` names the owners for an admin's list tags. */
  scope: string; owners: Record<string, string>;
  comfy: { url: string; connected: boolean; error?: string };
  /** The signed-in user's config, API keys masked. */
  config: UserConfig; packs: Pack[]; resources: Resource[];
  videos: Video[]; segments: Segment[]; takes: Take[]; subjects: Subject[]; jobs: ActiveJob[]; exports: ExportRun[];
};
