import type { Ratio, Res } from "./dims";
import type { SegmentMode, TakeModel, VideoModel } from "./labels";
import type { Features, Workflows } from "./recipes";
import type { MotionCfg, RefineCfg } from "./video-settings";
export type { SegmentMode, TakeModel, VideoModel };

export type ResourceType = "image" | "video" | "audio" | "voice";
/** design: AI 设计音色 (Drama 3). */
/** `record` / `camera`: recorded or photographed on the phone (员工移动端 round 3); others are server-made. */
export type ResourceSource = "upload" | "comfy" | "tts" | "design" | "record" | "camera";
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
export type Video = { id: string; name: string; ratio: Ratio; res: Res; ownerId: string | null; createdAt: number; packIds: string[]; motion: MotionCfg; refine: RefineCfg };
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
  /** 图片音色 (design 2026-10-25): 引用 image reference id → the 音色 (resource id) its person speaks with. */
  refVoice: Record<string, string>;
  /** The 「切换到引用模式」 hint is dismissed for this segment. */
  swDismiss: boolean;
};
/** 全局主体 (design v15): a video-wide character / prop reference. */
export type Subject = { id: string; videoId: string; resId: string; position: number; name: string; description: string; createdAt: number };
/** One successful generation of a segment (历史片段, design v11). */
export type Take = {
  id: string; segmentId: string; jobId: string | null; file: string; thumb: string | null; prompt: string;
  mode: SegmentMode; model: TakeModel; durationSec: number;
  genRatio: Ratio | null; genRes: Res | null; genDims: string | null; genSig: string | null; seed: number | null; createdAt: number;
  /** 后处理 (design v24): e.g. "SeedVR2 ×2", the take it was made from, and the size it was generated at (vs the video). */
  post: string | null; sourceTakeId: string | null; baseDims: string | null;
  /** 24 as H3 generates, 48 after 插帧. */
  fps: number;
  /** 实际发送: the prompt ComfyUI got; null for takes made before it was recorded. */
  sentPrompt: string | null;
  /** paramSig() of what it was generated from (已修改, mobile round 3); null for takes made before it was recorded. */
  paramSig: string | null;
  /** 工作流 (2026-10-28): the job's workflow name and recipe label, and the id of its kept ComfyUI graph; null before. */
  workflowName: string | null; recipe: string | null; workflowGraph: string | null;
};
/** voice_design: AI 设计音色, whose candidates wait on the job until one is saved as a 音色. */
export type JobKind = "segment" | "image" | "tts" | "post" | "voice_design";
export type VoiceCandidate = { k: "A" | "B" | "C"; note: string; file: string; durationSec: number; peaks: number[] };
export type JobStatus = "queued" | "running" | "success" | "error" | "cancelled";
export type JobMeta = {
  genRatio?: Ratio; genRes?: Res; genDims?: string; genSig?: string; motionFrom?: string; voiceIds?: string[]; speed?: number;
  /** Segment jobs: what the take is generated with (the prompt is the AI 改写 text when that is used). */
  prompt?: string; seed?: number;
  /** Segment jobs: the prompt as ComfyUI got it (实际发送). */
  sentPrompt?: string; mode?: SegmentMode; model?: TakeModel; durationSec?: number;
  /** Segment jobs: paramSig() of what was generated (已修改, mobile round 3); the take keeps it. */
  paramSig?: string;
  /** Segment jobs: the label of the recipe they ran (工作流, 2026-10-28); the take keeps it. */
  recipe?: string;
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
  rwModel: string; autoUseRw: boolean; models: LlmModel[]; comfyUrl: string;
};
/** Metadata of the latest live preview; the bytes are served by /api/jobs/[id]/preview. */
export type PreviewInfo = { mime: string; w: number; h: number; step: number; total: number; at: number };
export type ActiveJob = Job & { queuePos: number | null; preview?: PreviewInfo | null };
/** 任务 · 最近 (员工移动端 2026-10-26): a job that ended lately; `ownerId` lets a client tell its own from others'. */
export type HistoryJob = Pick<Job, "id" | "kind" | "label" | "whereLabel" | "targetId" | "status" | "error" | "finishedAt" | "ownerId">;
export type QuotaRequestStatus = "pending" | "approved" | "rejected";
/** 申请额度 (员工移动端 2026-10-26): `granted` is the monthly video quota (seconds) an approval set. */
export type QuotaRequest = { id: string; userId: string; note: string; status: QuotaRequestStatus; createdAt: number; decidedAt: number | null; decidedBy: string | null; granted: number | null };
/** 后台 · 额度申请: a request with its user's quota and this month's video use. */
export type AdminQuotaRequest = QuotaRequest & { user: { id: string; name: string; email: string; quotaVideoSec: number } | null; usedVideoSec: number; decidedByName: string | null };
export type AppState = {
  /** The signed-in user (design v29). */
  me: User | null;
  /** What the signed-in user's successful work used this month (design v29 额度). */
  usage: { videoSec: number; images: number };
  /** The signed-in user's latest 申请额度, whatever its status. */
  quotaRequest: QuotaRequest | null;
  /** 查看范围: "me", or for an admin "all" or a user id; `owners` names the owners for an admin's list tags. */
  scope: string; owners: Record<string, string>;
  comfy: { url: string; connected: boolean; error?: string };
  /** The signed-in user's config, API keys masked. */
  config: UserConfig; packs: Pack[]; resources: Resource[];
  videos: Video[]; segments: Segment[]; takes: Take[]; subjects: Subject[]; jobs: ActiveJob[]; exports: ExportRun[];
  /** Jobs in the 查看范围 that ended in the last 3 days, latest first, at most 30. */
  history: HistoryJob[];
};
