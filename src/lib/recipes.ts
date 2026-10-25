import { mpOf, type Res } from "./dims";
import { MODE_WORKFLOW, MODEL_SHORT, type SegmentMode, type VideoModel } from "./labels";
import type { AttentionBackend, SparseAttention, VsaGate } from "./workflows/h3";
import { H3, HEADSWAP, KREA2, KREA2_FREE, MOSS, QWEN } from "./workflows/models";

export type CapKey =
  | "img_t2i_qwen" | "img_t2i_krea" | "img_t2i_moss" | "img_edit" | "voice_design"
  | "vid_text" | "vid_frames" | "vid_ref" | "vid_fast" | "vid_fast_frames" | "vid_fast_ref"
  | "faceswap";
export type FeatKey = "tools" | "queue" | "rewrite" | "krea" | "moss" | "wfHint" | "comfyStatus";
export type Recipe = {
  id: string; label: string; short: string; steps?: number; sampler?: string; unet?: string; lora?: string; loraStrength?: number;
  weights?: "int8" | "w6a8"; attention?: AttentionBackend; sparse?: SparseAttention; vsaGate?: VsaGate; shift?: { video: number; audio: number };
  refPrefix?: boolean;
  /** Image recipes: the sampler's CFG and the text encoder, where they are not the workflow's own. */
  cfg?: number; clip?: string;
  /** LoRA recipes: the model the LoRA patches instead of the mode's FL2VA / REF2VA (weights then do not apply). */
  base?: string;
  /** 768p models (lightx2v's 768p LoRAs): the smallest pixel budget they generate at (design 2026-10-26). */
  minMp?: number;
};
/** A config's recipe per capability and switch per workbench module (one set per user, design v29). */
export type Workflows = Record<CapKey, string>;
export type Features = Record<FeatKey, boolean>;

export const CAPS: { k: CapKey; g: string; l: string }[] = [
  { k: "img_t2i_qwen", g: "图片", l: "文生图 · Qwen Image 2.1" },
  { k: "img_t2i_krea", g: "图片", l: "文生图 · Krea 2 Turbo" },
  { k: "img_t2i_moss", g: "图片", l: "文生图 · MOSS Image SFT" },
  { k: "img_edit", g: "图片", l: "引用编辑 · Qwen Image 2.1" },
  { k: "voice_design", g: "音色", l: "AI 设计音色" },
  // One row per video mode and tier, so each workflow can be tuned on its own.
  { k: "vid_text", g: "视频", l: "H3 · 标准 · 文生视频" },
  { k: "vid_frames", g: "视频", l: "H3 · 标准 · 首尾帧" },
  { k: "vid_ref", g: "视频", l: "H3 · 标准 · 引用" },
  { k: "vid_fast", g: "视频", l: "H3 · Fast · 文生视频" },
  { k: "vid_fast_frames", g: "视频", l: "H3 · Fast · 首尾帧" },
  { k: "vid_fast_ref", g: "视频", l: "H3 · Fast · 引用" },
  { k: "faceswap", g: "功能", l: "FaceSwap" },
];

const h3Weights: Recipe[] = [
  { id: "h3-int8", label: "H3 · INT8 权重", short: "INT8", weights: "int8" },
  { id: "h3-w6a8", label: "H3 · W6A8 权重（省显存）", short: "W6A8", weights: "w6a8" },
];
const kitchen: AttentionBackend = "comfy kitchen attention";
const vsa: SparseAttention = { keepPercent: 10, start: 0.2, end: 1 };
/** lightx2v's 768p FL2V LoRAs were distilled at video shift 6; the REF2V ones keep the model's own 12/3. */
const fl2vShift = (ref: boolean) => (ref ? {} : { shift: { video: 6, audio: 3 } });
/** lightx2v's 768p distillations: below 0.6 MP they leave the size they were trained at (1344×768). */
export const MIN_MP_768 = 0.6;
/**
 * The former Turbo tier, as Fast options since 2026-10-26: lightx2v's latest 8-step LoRAs (v1.1 768p, released
 * 2026-10-20) sampled euler as their authors do (LightX2V training_euler). The earlier default, v1.0 under
 * res_multistep from ComfyUI's template, is gone; comfy kitchen attention (2026-10-22: ~40% faster, the same picture) stays.
 */
const turboRecipes = (ref: boolean): Recipe[] => {
  const tag = ref ? "REF2V" : "FL2V";
  const v11: Omit<Recipe, "id" | "label" | "short"> = {
    weights: "int8", lora: ref ? H3.r2vTurboLora11 : H3.i2vTurboLora11, steps: 8, sampler: "euler", attention: kitchen, minMp: MIN_MP_768, ...fl2vShift(ref),
  };
  return [
    { id: "turbo-v11-kitchen", label: `Fast · Turbo · INT8 + ${tag} 8 步 LoRA v1.1 768p · comfy kitchen attention · euler`, short: "Turbo 8 步", ...v11 },
    { id: "turbo-v11-w6a8", label: `Fast · Turbo · W6A8 + ${tag} 8 步 LoRA v1.1 768p · comfy kitchen attention · euler（省显存）`, short: "Turbo 8 步 W6A8", ...v11, weights: "w6a8" },
    // VSA on a LoRA saves more time but changes the composition (2026-10-22).
    { id: "turbo-v11-vsa", label: `Fast · Turbo · INT8 + ${tag} 8 步 LoRA v1.1 768p · VSA + comfy kitchen attention · euler`, short: "Turbo 8 步 VSA", ...v11, sparse: vsa },
  ];
};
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

/**
 * Fast per mode: FastH3-Omni first (one checkpoint for all three modes; kept the reference clothing that ErosMax lost),
 * the former Turbo, 极速 (the mode's 4-step LoRA on the INT8 base model), Singularity, PRISM, then the merged models above.
 */
const fastRecipesFor = (ref: boolean): Recipe[] => [
  {
    id: "fast-omni", label: "Fast · FastH3-Omni · VSA + comfy kitchen attention · 8 步 euler", short: "Omni", unet: H3.omni,
    sparse: vsa, attention: kitchen, steps: 8, sampler: "euler", shift: { video: 12, audio: 3 }, refPrefix: true,
  },
  ...turboRecipes(ref),
  {
    id: "fast-lora4", label: `Fast · INT8 + ${ref ? "REF2V" : "FL2V"} 4 步 LoRA 768p · comfy kitchen attention（极速）`, short: "4 步 LoRA",
    weights: "int8", lora: ref ? H3.r2vTurbo4Lora : H3.i2vTurbo4Lora, steps: 4, sampler: "euler", attention: kitchen, minMp: MIN_MP_768, ...fl2vShift(ref),
  },
  // As fast as 极速 and more detailed in 文生 / 首尾帧 (2026-10-22); in 引用 it lost the reference's clothes every time, so
  // there it is an experiment that says so.
  // Its W6A8 file runs as fast and takes about 5 GB less GPU memory and RAM.
  ...([["fast-singularity", "", "", H3.singularity], ["fast-singularity-w6a8", " W6A8", "（省显存）", H3.singularityW6a8]] as const).map(([id, w, note, base]): Recipe => ({
    id, label: `Fast · Singularity v2${w} + REF2V 4 步 LoRA 768p · comfy kitchen attention${note}${ref ? "（实验：可能丢参考图服装）" : ""}`, short: `Singularity${w}`,
    base, lora: H3.r2vTurbo4Lora, steps: 4, sampler: "euler", attention: kitchen, minMp: MIN_MP_768,
  })),
  // OliviaRossi's merge of Singularity v2 and 10Eros-Max beta6 (8-step turbo, ~55% of it), loaded and sampled as the
  // user's MiniMax H3 Director workflow runs it (2026-10-26): sol-attn sparse attention (tau 1.3 from 20%) + comfy
  // kitchen attention, 8 steps euler / simple at shift 10/3. ~50 s sampling at 720P 5 s on video-pc; in 引用 it lost the
  // reference's clothes on 3 of 3 seeds as Singularity does (2026-10-26). Also at 10 steps, the merge being only ~55% turbo:
  // on the same seeds it gave nearly the same picture, sharpness, voice and clothing loss as 8, ~6 s more per 720P 5 s.
  ...([["fast-prism", 8, "PRISM"], ["fast-prism-10", 10, "PRISM 10 步"]] as const).map(([id, steps, short]): Recipe => ({
    id, label: `Fast · Singularity × 10Eros-Max PRISM · INT8 · sol-attn + comfy kitchen attention · ${steps} 步 euler${ref ? "（实验：可能丢参考图服装）" : "（实验）"}`, short,
    unet: H3.prism, sparse: { method: "sol-attn", tau: 1.3, start: 0.2, end: 1 }, attention: kitchen, steps, sampler: "euler", shift: { video: 10, audio: 3 },
  })),
  ...fastRecipes,
];
const fastFl = fastRecipesFor(false);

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
  // OpenMOSS's settings first (about 29 s at 2 MP on video-pc); DMD2 is the community 8-step LoRA at CFG 1 (about 3 s).
  img_t2i_moss: [
    { id: "moss-sft-50", label: "MOSS Image SFT · 50 步 · CFG 3（官方参数）", short: "SFT 50 步", steps: 50, cfg: 3 },
    { id: "moss-sft-dmd2", label: "MOSS Image SFT · DMD2 8 步 LoRA · CFG 1（快速）", short: "DMD2 8 步", steps: 8, cfg: 1, lora: MOSS.dmd2Lora },
    { id: "moss-sft-50-heretic", label: "MOSS Image SFT · 50 步 · heretic 文本编码器", short: "SFT 50 步 · heretic", steps: 50, cfg: 3, clip: MOSS.clipHeretic },
    { id: "moss-sft-dmd2-heretic", label: "MOSS Image SFT · DMD2 8 步 LoRA · heretic 文本编码器（快速）", short: "DMD2 8 步 · heretic", steps: 8, cfg: 1, lora: MOSS.dmd2Lora, clip: MOSS.clipHeretic },
  ],
  img_edit: [
    { id: "qwen-edit-25", label: "Qwen 2.1 编辑 · 25 步", short: "25 步", steps: 25 },
    { id: "qwen-edit-12", label: "Qwen 2.1 编辑 · 12 步（快速）", short: "12 步", steps: 12 },
  ],
  voice_design: [{ id: "drama3-fp8", label: "Fish Audio Drama 3 · FP8（按描述生成音色）", short: "Drama 3" }],
  vid_text: h3Weights,
  vid_frames: h3Weights,
  vid_ref: h3Weights,
  vid_fast: fastFl,
  vid_fast_frames: fastFl,
  vid_fast_ref: fastRecipesFor(true),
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
  { k: "moss", l: "MOSS Image 生图", d: "文生图模型可选项" },
  { k: "wfHint", l: "工作流名称提示", d: "生成按钮旁显示所用工作流" },
  { k: "comfyStatus", l: "ComfyUI 连接状态", d: "顶栏服务状态与模型标签" },
];

/** Factory recipes: what the Prod column held before per-user configs; Fast as benchmarked on video-pc 2026-10. */
export const DEFAULT_WORKFLOWS: Workflows = {
  img_t2i_qwen: "qwen-25",
  img_t2i_krea: "krea-realism",
  img_t2i_moss: "moss-sft-50",
  img_edit: "qwen-edit-25",
  voice_design: "drama3-fp8",
  vid_text: "h3-int8",
  vid_frames: "h3-int8",
  vid_ref: "h3-int8",
  vid_fast: "fast-omni",
  vid_fast_frames: "fast-omni",
  vid_fast_ref: "fast-omni",
  faceswap: "headswap-bf16",
};
/** Factory switches: stable modules on, experimental ones off. */
export const DEFAULT_FEATURES: Features = { tools: false, queue: true, rewrite: true, krea: false, moss: true, wfHint: false, comfyStatus: false };

export function recipeFor(c: { workflows: Workflows }, cap: CapKey): Recipe {
  return RECIPES[cap].find((r) => r.id === c.workflows[cap]) ?? RECIPES[cap][0];
}
/** The run-mode row a segment generates with: 标准 picks weights, Fast a base model or a LoRA, each per mode. */
export function videoCap(mode: SegmentMode, model: VideoModel): CapKey {
  if (model === "fast") return mode === "text" ? "vid_fast" : `vid_fast_${mode}`;
  return `vid_${mode}`;
}
/** The pixel budget a segment's workflow needs (0: any), e.g. 0.6 MP for a 768p model. */
export const minMpFor = (c: { workflows: Workflows }, mode: SegmentMode, model: VideoModel): number => recipeFor(c, videoCap(mode, model)).minMp ?? 0;
/** The video size suggested to a 768p workflow below its floor. */
export const SUGGESTED_RES_768 = "720P";
/** Why a segment's workflow cannot generate at the video's size (a 768p model below 0.6 MP), or null when it can. */
export function resFloorIssue(c: { workflows: Workflows }, mode: SegmentMode, model: VideoModel, res: Res): string | null {
  const r = recipeFor(c, videoCap(mode, model));
  if (!r.minMp || mpOf(res) >= r.minMp) return null;
  return `「${r.short}」是 768p 模型，分辨率需不低于 ${r.minMp}MP（建议 ${SUGGESTED_RES_768}）`;
}
/** Name of the ComfyUI workflow a segment submits: mode · model tier · the config's recipe. */
export function segmentWorkflowName(c: { workflows: Workflows }, mode: SegmentMode, model: VideoModel): string {
  const recipe = recipeFor(c, videoCap(mode, model));
  return `${MODE_WORKFLOW[mode]} · ${MODEL_SHORT[model]} · ${recipe.short}`;
}
export const featureOn = (c: { features: Features }, feat: FeatKey): boolean => c.features[feat] !== false;

/** Stored workflows with unknown recipes and missing capabilities set to the defaults. */
export function normalizeWorkflows(stored: unknown): Workflows {
  const wf = (stored ?? {}) as Partial<Record<CapKey, unknown>>;
  return Object.fromEntries(CAPS.map((c) => {
    const v = wf[c.k];
    return [c.k, typeof v === "string" && RECIPES[c.k].some((r) => r.id === v) ? v : DEFAULT_WORKFLOWS[c.k]];
  })) as Workflows;
}
/** Stored switches with anything that is not a boolean set to the default. */
export function normalizeFeatures(stored: unknown): Features {
  const ft = (stored ?? {}) as Partial<Record<FeatKey, unknown>>;
  return Object.fromEntries(FEATS.map((f) => [f.k, typeof ft[f.k] === "boolean" ? ft[f.k] : DEFAULT_FEATURES[f.k]])) as Features;
}
