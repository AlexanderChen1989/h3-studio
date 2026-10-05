export type SegmentMode = "text" | "frames" | "ref";
export type VideoModel = "standard" | "turbo" | "fast";
export const MODE_LABEL: Record<SegmentMode, string> = { text: "文字", frames: "首尾帧", ref: "引用" };
export const MODE_WORKFLOW: Record<SegmentMode, string> = { text: "H3 · 文生视频", frames: "H3 · 首尾帧生视频", ref: "H3 · 参考生视频" };
export const MODEL_LABEL: Record<VideoModel, string> = { standard: "MiniMax H3", turbo: "MiniMax H3 Turbo", fast: "MiniMax H3 Fast" };
export const MODEL_SHORT: Record<VideoModel, string> = { standard: "标准", turbo: "Turbo", fast: "Fast" };
export const TYPE_LABEL = { image: "图片", video: "视频", audio: "音频" } as const;
export const SOURCE_LABEL = { upload: "上传", comfy: "ComfyUI", tts: "TTS" } as const;
export type ImageModel = "qwen" | "krea" | "krea_free";
export const IMAGE_MODELS: { v: ImageModel; label: string; hint: string }[] = [
  { v: "qwen", label: "Qwen Image 2.1", hint: "细节与中文文字表现好" },
  { v: "krea", label: "Krea 2 Turbo", hint: "少步数快速出图" },
  { v: "krea_free", label: "Krea 2 Turbo Free", hint: "fineV5 基础模型 + 单 LoRA" },
];
export const imageModelLabel = (m: ImageModel): string => IMAGE_MODELS.find((x) => x.v === m)!.label;
/** Reference edit is Qwen-only; text-to-image can use either model. */
export const imageWorkflowLabel = (workflow: "t2i" | "edit", model: ImageModel): string =>
  workflow === "edit" ? "Qwen Image 2.1 · 引用编辑" : `${imageModelLabel(model)} · 文生图`;
export const TTS_LABEL = "FishAudio S2 · TTS";
