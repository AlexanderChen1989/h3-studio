import { MODE_WORKFLOW, MODEL_SHORT, type SegmentMode, type VideoModel } from "./labels";
import type { AttentionBackend, SparseAttention, VsaGate } from "./workflows/h3";
import { H3, HEADSWAP, KREA2, KREA2_FREE, QWEN, S2_MODEL } from "./workflows/models";

export type RunMode = "dev" | "prod";
export type CapKey =
  | "img_t2i_qwen" | "img_t2i_krea" | "img_edit" | "tts"
  | "vid_text" | "vid_frames" | "vid_ref" | "vid_turbo_text" | "vid_turbo_frames" | "vid_turbo_ref" | "vid_fast" | "vid_fast_frames" | "vid_fast_ref"
  | "faceswap";
export type FeatKey = "tools" | "queue" | "rewrite" | "krea" | "wfHint" | "comfyStatus";
export type Recipe = {
  id: string; label: string; short: string; steps?: number; sampler?: string; unet?: string; lora?: string; loraStrength?: number;
  weights?: "int8" | "w6a8"; attention?: AttentionBackend; sparse?: SparseAttention; vsaGate?: VsaGate; shift?: { video: number; audio: number }; ttsModel?: string;
};
export type ModeMap<T> = { dev: T; prod: T };
export type RunModeConfig = { runMode: RunMode; workflows: Record<CapKey, ModeMap<string>>; features: Record<FeatKey, ModeMap<boolean>> };

export const CAPS: { k: CapKey; g: string; l: string }[] = [
  { k: "img_t2i_qwen", g: "图片", l: "文生图 · Qwen Image 2.1" },
  { k: "img_t2i_krea", g: "图片", l: "文生图 · Krea 2 Turbo" },
  { k: "img_edit", g: "图片", l: "引用编辑 · Qwen Image 2.1" },
  { k: "tts", g: "TTS", l: "语音合成（独白 / 对话）" },
  // One row per video mode and tier, so each workflow can be tuned on its own.
  { k: "vid_text", g: "视频", l: "H3 · 标准 · 文生视频" },
  { k: "vid_frames", g: "视频", l: "H3 · 标准 · 首尾帧" },
  { k: "vid_ref", g: "视频", l: "H3 · 标准 · 引用" },
  { k: "vid_turbo_text", g: "视频", l: "H3 · Turbo · 文生视频" },
  { k: "vid_turbo_frames", g: "视频", l: "H3 · Turbo · 首尾帧" },
  { k: "vid_turbo_ref", g: "视频", l: "H3 · Turbo · 引用" },
  { k: "vid_fast", g: "视频", l: "H3 · Fast · 文生视频" },
  { k: "vid_fast_frames", g: "视频", l: "H3 · Fast · 首尾帧" },
  { k: "vid_fast_ref", g: "视频", l: "H3 · Fast · 引用" },
  { k: "faceswap", g: "功能", l: "FaceSwap" },
];

const h3Weights: Recipe[] = [
  { id: "h3-int8", label: "H3 · INT8 权重", short: "INT8", weights: "int8" },
  { id: "h3-w6a8", label: "H3 · W6A8 权重（省显存）", short: "W6A8", weights: "w6a8" },
];
/** Real recipe variants that exist on video-pc (models / LoRAs / step counts). */
const fastRecipes: Recipe[] = [
  { id: "fast-fused", label: "Fast · 融合模型（refdelta turbo8）", short: "融合", unet: H3.fast },
  { id: "fast-erosmax", label: "Fast · ErosMax beta4 · pytorch attention", short: "ErosMax", unet: H3.erosMax, attention: "pytorch attention" },
  // h3director.json loading (VSA sparse attention + comfy kitchen attention); sampling as tuned in its 高级采样:
  // 10 steps lcm / simple, shift 10 / 3 (the workflow ships 8 steps, shift 12).
  {
    id: "fast-erosmax6", label: "Fast · ErosMax beta6 · VSA · 10 步 lcm", short: "ErosMax β6", unet: H3.erosMax6, attention: "comfy kitchen attention",
    sparse: { keepPercent: 10, start: 0.2, end: 1 }, steps: 10, sampler: "lcm", shift: { video: 10, audio: 3 },
  },
  // Kablex/ComfyUI-Ref2VA-VSA on beta6: FastH3 VSA gates transplanted, references dense, video at sparsity 0.90 (the
  // speed of the row above; tested on video-pc it kept reference details that row lost).
  {
    id: "fast-erosmax6-r2vsa", label: "Fast · ErosMax beta6 · Ref2VA-VSA · 10 步 lcm（实验）", short: "β6 R2V-VSA",
    unet: H3.erosMax6R2V, vsaGate: { file: H3.fastH3VsaGate, sparsity: 0.9 }, steps: 10, sampler: "lcm", shift: { video: 10, audio: 3 },
  },
];

export const RECIPES: Record<CapKey, Recipe[]> = {
  img_t2i_qwen: [
    { id: "qwen-25", label: "Qwen 2.1 · 25 步", short: "25 步", steps: 25 },
    { id: "qwen-12", label: "Qwen 2.1 · 12 步（快速）", short: "12 步", steps: 12 },
  ],
  img_t2i_krea: [
    { id: "krea-realism", label: "Krea2 Turbo · Realism LoRA", short: "Realism", lora: KREA2.lora },
    { id: "krea-textfusion", label: "Krea2 Turbo · TextFusion LoRA", short: "TextFusion", lora: KREA2.loraTextFusion },
    // moodyKrea2Mix v8 base model with its single LoRA, 10 steps euler; same heretic encoder.
    { id: "krea-free", label: "Krea 2 Turbo Free", short: "Free", unet: KREA2_FREE.unet, lora: KREA2_FREE.lora, loraStrength: KREA2_FREE.loraStrength, steps: KREA2_FREE.steps, sampler: KREA2_FREE.sampler },
  ],
  img_edit: [
    { id: "qwen-edit-25", label: "Qwen 2.1 编辑 · 25 步", short: "25 步", steps: 25 },
    { id: "qwen-edit-12", label: "Qwen 2.1 编辑 · 12 步（快速）", short: "12 步", steps: 12 },
  ],
  tts: [{ id: "s2-pro-fp8", label: "FishS2 · S2 Pro FP8", short: "S2 Pro FP8", ttsModel: S2_MODEL }],
  vid_text: h3Weights,
  vid_frames: h3Weights,
  vid_ref: h3Weights,
  vid_turbo_text: h3Weights,
  vid_turbo_frames: h3Weights,
  vid_turbo_ref: h3Weights,
  // Fast-tier base model, one row per mode with the same choices (标准 / Turbo use the weights rows above).
  vid_fast: fastRecipes,
  vid_fast_frames: fastRecipes,
  vid_fast_ref: fastRecipes,
  faceswap: [
    { id: "headswap-bf16", label: "HeadSwap · Qwen 2.1 BF16（headswap.json）", short: "HeadSwap BF16", unet: HEADSWAP.unet },
    { id: "headswap-int8", label: "HeadSwap · Qwen 2.1 INT8（省显存）", short: "HeadSwap INT8", unet: QWEN.unet },
  ],
};

export const FEATS: { k: FeatKey; l: string; d: string }[] = [
  { k: "tools", l: "功能分页", d: "顶栏「功能」：FaceSwap 等独立工作流" },
  { k: "queue", l: "任务队列", d: "顶栏队列入口与终止任务" },
  { k: "rewrite", l: "提示词 AI 改写", d: "片段编辑器中的改写入口" },
  { k: "krea", l: "Krea 2 Turbo 生图", d: "文生图模型可选项" },
  { k: "wfHint", l: "工作流名称提示", d: "生成按钮旁显示所用工作流" },
  { k: "comfyStatus", l: "ComfyUI 连接状态", d: "顶栏服务状态与模型标签" },
];

export const DEFAULT_WORKFLOWS: Record<CapKey, ModeMap<string>> = {
  img_t2i_qwen: { dev: "qwen-12", prod: "qwen-25" },
  img_t2i_krea: { dev: "krea-realism", prod: "krea-realism" },
  img_edit: { dev: "qwen-edit-12", prod: "qwen-edit-25" },
  tts: { dev: "s2-pro-fp8", prod: "s2-pro-fp8" },
  vid_text: { dev: "h3-w6a8", prod: "h3-int8" },
  vid_frames: { dev: "h3-w6a8", prod: "h3-int8" },
  vid_ref: { dev: "h3-w6a8", prod: "h3-int8" },
  vid_turbo_text: { dev: "h3-w6a8", prod: "h3-int8" },
  vid_turbo_frames: { dev: "h3-w6a8", prod: "h3-int8" },
  vid_turbo_ref: { dev: "h3-w6a8", prod: "h3-int8" },
  vid_fast: { dev: "fast-erosmax6", prod: "fast-erosmax6" },
  vid_fast_frames: { dev: "fast-erosmax6", prod: "fast-erosmax6" },
  vid_fast_ref: { dev: "fast-erosmax6", prod: "fast-erosmax6" },
  faceswap: { dev: "headswap-bf16", prod: "headswap-bf16" },
};
export const DEFAULT_FEATURES: Record<FeatKey, ModeMap<boolean>> = {
  tools: { dev: true, prod: false },
  queue: { dev: true, prod: true },
  rewrite: { dev: true, prod: true },
  krea: { dev: true, prod: false },
  wfHint: { dev: true, prod: false },
  comfyStatus: { dev: true, prod: false },
};

export const runModeLabel = (m: RunMode): string => (m === "prod" ? "Prod 生产" : "Dev 开发");

export function recipeFor(s: Pick<RunModeConfig, "runMode" | "workflows">, cap: CapKey): Recipe {
  const id = s.workflows[cap]?.[s.runMode];
  return RECIPES[cap].find((r) => r.id === id) ?? RECIPES[cap][0];
}
/** The run-mode row a segment generates with: 标准 / Turbo pick weights, Fast a base model, each per mode. */
export function videoCap(mode: SegmentMode, model: VideoModel): CapKey {
  if (model === "fast") return mode === "text" ? "vid_fast" : `vid_fast_${mode}`;
  return model === "turbo" ? `vid_turbo_${mode}` : `vid_${mode}`;
}
/** Name of the ComfyUI workflow a segment submits: mode · model tier · recipe in the current run mode. */
export function segmentWorkflowName(s: Pick<RunModeConfig, "runMode" | "workflows">, mode: SegmentMode, model: VideoModel): string {
  const recipe = recipeFor(s, videoCap(mode, model));
  return `${MODE_WORKFLOW[mode]} · ${MODEL_SHORT[model]} · ${recipe.short}`;
}
export const featureOn = (s: Pick<RunModeConfig, "runMode" | "features">, feat: FeatKey): boolean => s.features[feat]?.[s.runMode] !== false;

/** Normalises stored run-mode config: unknown modes/recipes fall back to defaults, missing keys are filled in. */
export function mergeRunMode(stored: { runMode?: unknown; workflows?: unknown; features?: unknown }): RunModeConfig {
  const wf = (stored.workflows ?? {}) as Partial<Record<CapKey, Partial<ModeMap<unknown>>>>;
  const ft = (stored.features ?? {}) as Partial<Record<FeatKey, Partial<ModeMap<unknown>>>>;
  const pick = (cap: CapKey, m: RunMode) => {
    const v = wf[cap]?.[m];
    return typeof v === "string" && RECIPES[cap].some((r) => r.id === v) ? v : DEFAULT_WORKFLOWS[cap][m];
  };
  const flag = (f: FeatKey, m: RunMode) => (typeof ft[f]?.[m] === "boolean" ? (ft[f]![m] as boolean) : DEFAULT_FEATURES[f][m]);
  return {
    runMode: stored.runMode === "prod" ? "prod" : "dev",
    workflows: Object.fromEntries(CAPS.map((c) => [c.k, { dev: pick(c.k, "dev"), prod: pick(c.k, "prod") }])) as RunModeConfig["workflows"],
    features: Object.fromEntries(FEATS.map((f) => [f.k, { dev: flag(f.k, "dev"), prod: flag(f.k, "prod") }])) as RunModeConfig["features"],
  };
}
