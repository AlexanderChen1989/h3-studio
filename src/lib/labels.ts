export type SegmentMode = "text" | "frames" | "ref";
/** The tiers a segment can pick; Turbo became Fast recipes on 2026-10-26 (its LoRAs are Fast options now). */
export type VideoModel = "standard" | "fast";
export const VIDEO_MODELS: readonly VideoModel[] = ["standard", "fast"];
/** What a take or job records: takes made before 2026-10-26 can still say Turbo. */
export type TakeModel = VideoModel | "turbo";
export const MODE_LABEL: Record<SegmentMode, string> = { text: "文字", frames: "首尾帧", ref: "引用" };
export const MODE_WORKFLOW: Record<SegmentMode, string> = { text: "H3 · 文生视频", frames: "H3 · 首尾帧生视频", ref: "H3 · 参考生视频" };
export const MODEL_LABEL: Record<TakeModel, string> = { standard: "MiniMax H3", turbo: "MiniMax H3 Turbo", fast: "MiniMax H3 Fast" };
export const MODEL_SHORT: Record<VideoModel, string> = { standard: "标准", fast: "Fast" };
export const TYPE_LABEL = { image: "图片", video: "视频", audio: "音频", voice: "音色" } as const;
export const SOURCE_LABEL = { upload: "上传", comfy: "ComfyUI", tts: "TTS（旧）", design: "AI 设计", record: "手机录制", camera: "手机拍摄" } as const;
export type ImageModel = "qwen" | "krea" | "moss";
export const IMAGE_MODELS: { v: ImageModel; label: string; hint: string }[] = [
  { v: "qwen", label: "Qwen Image 2.1", hint: "细节与中文文字表现好" },
  { v: "krea", label: "Krea 2 Turbo", hint: "少步数快速出图" },
  { v: "moss", label: "MOSS Image", hint: "文字渲染与版式好" },
];
export const imageModelLabel = (m: ImageModel): string => IMAGE_MODELS.find((x) => x.v === m)!.label;
/** Reference edit is Qwen-only; text-to-image can use either model. */
export const imageWorkflowLabel = (workflow: "t2i" | "edit", model: ImageModel): string =>
  workflow === "edit" ? "Qwen Image 2.1 · 引用编辑" : `${imageModelLabel(model)} · 文生图`;
export const VOICE_DESIGN_LABEL = "AI 设计音色";
/** 账号 (design v29). */
export const ROLE_LABEL = { admin: "管理员", user: "普通用户" } as const;
export const STATUS_LABEL = { active: "正常", invited: "待接受邀请", disabled: "已禁用" } as const;
