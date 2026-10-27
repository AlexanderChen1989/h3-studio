import { blob, index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { JobMeta, ResourceMeta, SegmentRewrite } from "../types";
import type { MotionCfg, RefineCfg } from "../video-settings";

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
});
/** 账号 (design v29): login by email; role admin | user; invited accounts have no password until the invite is used. */
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  role: text("role", { enum: ["admin", "user"] }).notNull(),
  status: text("status", { enum: ["active", "invited", "disabled"] }).notNull(),
  passwordHash: text("password_hash"),
  mustChangePassword: integer("must_change_password", { mode: "boolean" }).notNull().default(false),
  /** Monthly quotas: video seconds and images. */
  quotaVideoSec: integer("quota_video_sec").notNull().default(300),
  quotaImages: integer("quota_images").notNull().default(200),
  createdAt: integer("created_at").notNull(),
  lastLoginAt: integer("last_login_at"),
});
/** A login: the id is the SHA-256 of the cookie token, which is never stored. */
/** 配置 (design v29): `owner` is "template", a user id, or "first-admin" (the former Dev settings, until /setup). */
export const userConfigs = sqliteTable("user_configs", {
  owner: text("owner").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: integer("updated_at").notNull(),
});
/**
 * 用量 (design v29): one row per successful job that counts against the owner's monthly quota — video seconds for a
 * segment or 后处理, images for 文生图 / 引用编辑 / 超分 / FaceSwap.
 */
export const usage = sqliteTable("usage", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  jobId: text("job_id").notNull(),
  kind: text("kind", { enum: ["video", "image"] }).notNull(),
  amount: real("amount").notNull(),
  createdAt: integer("created_at").notNull(),
}, (t) => [index("usage_user_time").on(t.userId, t.createdAt)]);
/**
 * 操作日志 (design v29): sign-ins, user changes and setting saves. `actorName` is kept as it was (the email typed for a
 * failed sign-in), so entries outlive the account; `actorId` is null when nobody was signed in.
 */
export const auditLog = sqliteTable("audit_log", {
  id: text("id").primaryKey(),
  at: integer("at").notNull(),
  actorId: text("actor_id"),
  actorName: text("actor_name").notNull(),
  type: text("type", { enum: ["login", "user", "setting"] }).notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull(),
}, (t) => [index("audit_log_at").on(t.at)]);
/**
 * 申请额度 (员工移动端 2026-10-26): a user asks for more video seconds; an admin approves, setting the new monthly quota
 * (`granted`), or rejects. One pending request per user.
 */
export const quotaRequests = sqliteTable("quota_requests", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  note: text("note").notNull().default(""),
  status: text("status", { enum: ["pending", "approved", "rejected"] }).notNull(),
  createdAt: integer("created_at").notNull(),
  decidedAt: integer("decided_at"),
  decidedBy: text("decided_by"),
  granted: integer("granted"),
}, (t) => [index("quota_requests_user").on(t.userId, t.createdAt)]);
export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: integer("created_at").notNull(),
  lastSeenAt: integer("last_seen_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});
/** One-time invite links: the key is the SHA-256 of the link token. */
export const invites = sqliteTable("invites", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  usedAt: integer("used_at"),
});
export const packs = sqliteTable("packs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  /** 归属 (design v29); null only for content made before accounts, until the first admin is created. */
  ownerId: text("owner_id"),
});
export const resources = sqliteTable("resources", {
  id: text("id").primaryKey(),
  packId: text("pack_id").notNull().references(() => packs.id, { onDelete: "cascade" }),
  type: text("type", { enum: ["image", "video", "audio", "voice"] }).notNull(),
  source: text("source", { enum: ["upload", "comfy", "tts", "design", "record", "camera"] }).notNull(),
  name: text("name").notNull(),
  file: text("file"),
  thumb: text("thumb"),
  width: integer("width"),
  height: integer("height"),
  durationSec: real("duration_sec"),
  status: text("status", { enum: ["ready", "generating", "failed"] }).notNull(),
  meta: text("meta", { mode: "json" }).$type<ResourceMeta>().notNull().$defaultFn(() => ({})),
  jobId: text("job_id"),
  /** 图片描述 (design v16): identity notes for images, copied into a 全局主体 when one is added. */
  description: text("description").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});
/** Retired: 音色 are `voice` resources since 2026-10-24 (migration:voices-to-resources); kept for that migration. */
export const voices = sqliteTable("voices", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  lang: text("lang").notNull(),
  refFile: text("ref_file").notNull(),
  refText: text("ref_text").notNull(),
  durationSec: real("duration_sec").notNull(),
  peaks: text("peaks", { mode: "json" }).$type<number[]>().notNull(),
  uses: integer("uses").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  ownerId: text("owner_id"),
});
export const videos = sqliteTable("videos", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  ratio: text("ratio").notNull(),
  res: text("res").notNull(),
  createdAt: integer("created_at").notNull(),
  /** Motion · 运动连贯 / Refine · 精修放大; null = defaults (lib/video-settings). */
  motion: text("motion", { mode: "json" }).$type<MotionCfg | null>(),
  refine: text("refine", { mode: "json" }).$type<RefineCfg | null>(),
  ownerId: text("owner_id"),
  /** Retired 2026-10-25 (角色音色 for TTS); kept so old rows still read. */
  voiceBind: text("voice_bind", { mode: "json" }).$type<Record<string, string>>().notNull().default({}),
});
export const videoPacks = sqliteTable(
  "video_packs",
  {
    videoId: text("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
    packId: text("pack_id").notNull().references(() => packs.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.videoId, t.packId] })],
);
export const segments = sqliteTable("segments", {
  id: text("id").primaryKey(),
  videoId: text("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  mode: text("mode", { enum: ["text", "frames", "ref"] }).notNull(),
  /** "turbo" until 2026-10-26 (migration:turbo-into-fast); takes keep it. */
  model: text("model", { enum: ["standard", "fast"] }).notNull(),
  durationSec: integer("duration_sec").notNull(),
  prompt: text("prompt").notNull().default(""),
  rewrite: text("rewrite", { mode: "json" }).$type<SegmentRewrite | null>(),
  firstRes: text("first_res"),
  lastRes: text("last_res"),
  refs: text("refs", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  status: text("status", { enum: ["draft", "running", "done", "failed"] }).notNull(),
  stopped: integer("stopped", { mode: "boolean" }).notNull().default(false),
  outputFile: text("output_file"),
  thumb: text("thumb"),
  genRatio: text("gen_ratio"),
  genRes: text("gen_res"),
  genDims: text("gen_dims"),
  /** 人脸修复: run the Director-style face refine after generation. */
  faceFix: integer("face_fix", { mode: "boolean" }).notNull().default(false),
  /** 清晰增强: NVIDIA RTX Deblur on the delivered frames. */
  sharpen: integer("sharpen", { mode: "boolean" }).notNull().default(false),
  /** Motion 衔接前一片段 (design v9): pin the previous segment's tail; ignored for the first segment. */
  motion: integer("motion", { mode: "boolean" }).notNull().default(true),
  /** segSig() of the Motion / Refine settings this take was generated with. */
  genSig: text("gen_sig"),
  error: text("error"),
  jobId: text("job_id"),
  seed: integer("seed"),
  /** 历史片段 (design v11): the take used for export; the output columns above are a copy of it. */
  takeId: text("take_id"),
  /** Per-segment 全局主体 ticks (design v15). Unused since design v27 (every 引用 segment uses all subjects); read only by the data migrations. */
  subj: text("subj", { mode: "json" }).$type<string[]>().notNull().default([]),
  /** 后处理 (design v24): copies of the picked take's post tag and pre-upscale size. */
  genPost: text("gen_post"),
  genBaseDims: text("gen_base_dims"),
  /** The picked take's frame rate (null: from before 插帧, 24). */
  genFps: integer("gen_fps"),
  /** Retired 2026-10-25 with TTS (对白 lines, their synthesized audio, 对白来源); kept so old rows still read. */
  dlg: text("dlg", { mode: "json" }).$type<unknown[]>().notNull().default([]),
  dlgRes: text("dlg_res"),
  voiceSrc: text("voice_src").notNull().default("tts"),
  /** 图片音色 (design 2026-10-25): 引用 image reference id → the 音色 its person speaks with (an <Audio N> of its own). */
  refVoice: text("ref_voice", { mode: "json" }).$type<Record<string, string>>().notNull().default({}),
  /** The 「切换到引用模式」 hint was dismissed for this segment (文生 / 首尾帧 prompts with quoted lines). */
  swDismiss: integer("sw_dismiss", { mode: "boolean" }).notNull().default(false),
});
/** 全局主体: a character / prop image reused across a video's segments, with identity notes for AI 改写. */
export const subjects = sqliteTable("subjects", {
  id: text("id").primaryKey(),
  videoId: text("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  resId: text("res_id").notNull().references(() => resources.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});
/** 历史片段: every successful generation of a segment, newest last. */
export const segmentTakes = sqliteTable("segment_takes", {
  id: text("id").primaryKey(),
  segmentId: text("segment_id").notNull().references(() => segments.id, { onDelete: "cascade" }),
  jobId: text("job_id"),
  file: text("file").notNull(),
  thumb: text("thumb"),
  /** The prompt the take was generated with (the AI 改写 text when that was used). */
  prompt: text("prompt").notNull(),
  mode: text("mode", { enum: ["text", "frames", "ref"] }).notNull(),
  model: text("model", { enum: ["standard", "turbo", "fast"] }).notNull(),
  durationSec: integer("duration_sec").notNull(),
  genRatio: text("gen_ratio"),
  genRes: text("gen_res"),
  genDims: text("gen_dims"),
  genSig: text("gen_sig"),
  seed: integer("seed"),
  createdAt: integer("created_at").notNull(),
  /** 后处理 (design v24): e.g. "SeedVR2 ×2"; the take it was made from; that take's generated size (compared with the video). */
  post: text("post"),
  sourceTakeId: text("source_take_id"),
  baseDims: text("base_dims"),
  /** 24, or 48 after 插帧. */
  fps: integer("fps").notNull().default(24),
  /** 实际发送: the prompt ComfyUI got (@n as <Picture n>…, plus any reference preamble); null before it was recorded. */
  sentPrompt: text("sent_prompt"),
  /** paramSig() of the segment it was generated from (已修改, mobile round 3); null before it was recorded. */
  paramSig: text("param_sig"),
  /** 工作流 (2026-10-28): the job's workflow name and recipe label; the workflow_graphs row (its job id) holding the graph. */
  workflowName: text("workflow_name"),
  recipe: text("recipe"),
  workflowGraph: text("workflow_graph"),
});
/**
 * The API graph a video job sent to ComfyUI, gzipped JSON (~1 KB; 2026-10-28), kept while a take uses it: a failed or
 * cancelled job's, and a deleted take's, are pruned. Its own table so job and take reads never load it.
 */
export const workflowGraphs = sqliteTable("workflow_graphs", {
  jobId: text("job_id").primaryKey(),
  graph: blob("graph", { mode: "buffer" }).$type<Buffer>().notNull(),
  createdAt: integer("created_at").notNull(),
});
export const jobs = sqliteTable("jobs", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["segment", "image", "tts", "post", "voice_design"] }).notNull(),
  targetId: text("target_id").notNull(),
  promptId: text("prompt_id").notNull(),
  status: text("status", { enum: ["queued", "running", "success", "error", "cancelled"] }).notNull(),
  progress: real("progress").notNull().default(0),
  samplerNode: text("sampler_node"),
  workflowName: text("workflow_name").notNull(),
  label: text("label").notNull(),
  whereLabel: text("where_label").notNull(),
  remoteInputs: text("remote_inputs", { mode: "json" }).$type<string[]>().notNull().$defaultFn(() => []),
  meta: text("meta", { mode: "json" }).$type<JobMeta>().notNull().$defaultFn(() => ({})),
  error: text("error"),
  createdAt: integer("created_at").notNull(),
  startedAt: integer("started_at"),
  finishedAt: integer("finished_at"),
  /** Who submitted it: their config, quota and usage. */
  ownerId: text("owner_id"),
  /** The ComfyUI the job was sent to (design v29: each user's config has its own). */
  comfyUrl: text("comfy_url"),
});
export const exportRuns = sqliteTable("exports", {
  id: text("id").primaryKey(),
  videoId: text("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["running", "done", "failed"] }).notNull(),
  progress: real("progress").notNull().default(0),
  file: text("file"),
  error: text("error"),
  createdAt: integer("created_at").notNull(),
});
