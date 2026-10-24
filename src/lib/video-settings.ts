import { z } from "zod";
import { videoDims, type Dims, type Ratio, type Res } from "./dims";

/** context_length values H3 encodes as one clip (17k+5 frames); any other length falls back to per-frame still guides. */
export const MOTION_CTX = [5, 22, 39, 56] as const;
/**
 * Motion · 运动衔接参数 (per video): how much of the previous segment's tail (frames / audio) a segment pins at its
 * head. Whether a segment connects at all is its own `motion` flag (design v9); the first segment never does.
 */
export const MotionSchema = z
  .object({
    ctx: z.number().int().refine((n) => (MOTION_CTX as readonly number[]).includes(n), { message: "context_length 只能是 5 / 22 / 39 / 56 帧" }),
    actx: z.number().int().min(1).max(56),
  })
  .refine((m) => m.actx <= m.ctx, { message: "audio_context_length 不能大于 context_length", path: ["actx"] });
/**
 * 后处理 · SeedVR2 (design v24): the video-pc workflow utility_seedvr2_3b_int8_upscale_video run on a finished take.
 * Model lists are what video-pc has installed (the design also lists fp16 / fp8 / sharp variants that are not there).
 */
export const SV_OPTS = {
  sampler: ["euler", "euler_ancestral", "heun", "dpmpp_2m", "dpmpp_sde", "uni_pc"],
  scheduler: ["simple", "normal", "karras", "exponential", "sgm_uniform", "beta"],
  color: ["lab", "wavelet", "adain", "none"],
  unet: [
    "seedvr2/seedvr2_3b_int8_convrot.safetensors", "seedvr2/seedvr2_7b_int8_convrot.safetensors",
    "seedvr2/seedvr2_7b_sharp_int8_convrot.safetensors", "seedvr2/seedvr2_7b_sharp_nvfp4.safetensors",
  ],
  vae: ["seedvr2/seedvr2_ema_vae_fp16.safetensors"],
} as const;
const oneOf = <T extends readonly [string, ...string[]]>(xs: T) => z.enum(xs);
export const SeedVR2Schema = z.object({
  scale: z.number().min(1).max(4),
  seed: z.number().int().min(0).max(1e15),
  /** 每次随机: a fresh seed per generation instead of `seed`. */
  randSeed: z.boolean(),
  sampler: oneOf(SV_OPTS.sampler),
  scheduler: oneOf(SV_OPTS.scheduler),
  denoise: z.number().min(0).max(1),
  color: oneOf(SV_OPTS.color),
  /** split_latent: sample in temporal chunks (SeedVR2TemporalChunk / Merge) to bound VRAM. */
  split: z.boolean(),
  overlap: z.number().int().min(0).max(16),
  unet: oneOf(SV_OPTS.unet),
  vae: oneOf(SV_OPTS.vae),
});
export type SeedVR2Cfg = z.infer<typeof SeedVR2Schema>;
/**
 * The workflow's parameters, except split_latent: on, with 2 latent frames (~8 video frames) crossfaded between chunks.
 * Unsplit, 5 s 720P at ×2 (2560×1440) nearly fills video-pc's 32 GB GPU (it ran out in tests, 2026-10-22).
 */
export const DEF_SV: SeedVR2Cfg = {
  scale: 2, seed: 959948902156062, randSeed: false, sampler: "euler", scheduler: "simple", denoise: 1, color: "lab",
  split: true, overlap: 2, unet: "seedvr2/seedvr2_3b_int8_convrot.safetensors", vae: "seedvr2/seedvr2_ema_vae_fp16.safetensors",
};

/** 后处理 · RTX: NVIDIA VFX upscale by `scale`, after a same-size Deblur when `deblur`. */
export const RtxPostSchema = z.object({ scale: z.number().min(1).max(4), deblur: z.boolean() });
export type RtxPostCfg = z.infer<typeof RtxPostSchema>;
export const DEF_RTX: RtxPostCfg = { scale: 1.5, deblur: true };

/** Refine · 精修放大: learned latent upscale + a low-denoise second pass (SeedVR2 moved to 后处理 in design v24). */
export const RefineSchema = z.object({
  on: z.boolean(),
  scale: z.number().min(1).max(2),
  steps: z.number().int().min(1).max(20),
  denoise: z.number().min(0.05).max(1),
});
export type MotionCfg = z.infer<typeof MotionSchema>;
export type RefineCfg = z.infer<typeof RefineSchema>;


export const DEF_MOTION: MotionCfg = { ctx: 22, actx: 22 };
export const DEF_REFINE: RefineCfg = { on: false, scale: 1.5, steps: 4, denoise: 0.3 };

type WithSettings = { motion?: Partial<MotionCfg> | null; refine?: Partial<RefineCfg> | null };
export function vMotion(v: WithSettings): MotionCfg {
  const m = { ...DEF_MOTION, ...(v.motion ?? {}) }; // drops the pre-v9 per-video `on`
  // Lengths saved before MOTION_CTX snap to the nearest clip length; the audio window stays within it.
  const ctx = MOTION_CTX.reduce((best, g) => (Math.abs(g - m.ctx) < Math.abs(best - m.ctx) ? g : best), MOTION_CTX[0]);
  return { ctx, actx: Math.max(1, Math.min(m.actx, ctx)) };
}
/** Stored Refine with defaults filled in; design v23's `method` / `sv` fields are left out. */
export function vRefine(v: WithSettings): RefineCfg {
  const { on, scale, steps, denoise } = { ...DEF_REFINE, ...(v.refine ?? {}) };
  return { on, scale, steps, denoise };
}

/**
 * A segment's Motion when created or switched to another mode: off in every mode, turned on per segment. A connected
 * segment can only be queued once the previous one has finished, so connecting is a choice, not the default.
 */
export const MOTION_DEFAULT = false;

/** Whether a segment pins the previous one: not the first, and not turned off in the segment editor. */
export const connects = (seg: { motion: boolean }, index: number): boolean => index > 0 && seg.motion;

/**
 * Signature of the settings a take was generated with (design v9 segSig): the segment's Motion connection and the
 * video's Refine. Takes from before Motion / Refine existed are compared as `segSig({}, seg, index)` (defaults).
 */
export function segSig(v: WithSettings, seg: { motion: boolean }, index: number): string {
  const m = vMotion(v), r = vRefine(v);
  return `${connects(seg, index) ? `m${m.ctx}/${m.actx}` : "m0"}|${r.on ? `r${r.scale}/${r.steps}/${r.denoise}` : "r0"}`;
}

/** Delivered size: the output size, or with Refine on the output size × scale on the 8-pixel grid (design finalWH). */
export function finalDims(ratio: Ratio, res: Res, refine: RefineCfg): Dims {
  const d = videoDims(ratio, res);
  if (!refine.on) return d;
  return scaleDims(d, refine.scale);
}
/** A size × k on the 8-pixel grid (design finalWH / 后处理 up()). */
export function scaleDims(d: Dims, k: number): Dims {
  return { width: Math.round((d.width * k) / 8) * 8, height: Math.round((d.height * k) / 8) * 8 };
}

/**
 * 后处理 size lines by pixel count, whatever the aspect: 1080p (1920×1080), up to which upscales go by default and
 * above which it warns, and 2K (2560×1440), above which it is refused.
 */
export const POST_1080P_PX = 1920 * 1080;
export const POST_2K_PX = 2560 * 1440;
const pixels = (d: Dims) => d.width * d.height;
/** The largest multiplier (0.01 steps, at least ×1) that keeps a take within 1080p's pixels on the 8-pixel grid. */
export function fit1080Scale(d: Dims): number {
  let k = Math.floor(Math.sqrt(POST_1080P_PX / pixels(d)) * 100) / 100;
  while (k > 1 && pixels(scaleDims(d, k)) > POST_1080P_PX) k = Math.round((k - 0.01) * 100) / 100;
  return Math.max(1, k);
}
/** An upscale's default: the smaller of ×2 and 1080p. */
export const defaultPostScale = (d: Dims): number => Math.min(2, fit1080Scale(d));
export const postSizeLevel = (out: Dims): "ok" | "warn" | "over" => (pixels(out) > POST_2K_PX ? "over" : pixels(out) > POST_1080P_PX ? "warn" : "ok");

/** "seedvr2/seedvr2_7b_sharp_nvfp4.safetensors" → "seedvr2_7b_sharp_nvfp4", as the design labels models. */
export const svModelLabel = (unet: string) => unet.replace(/^seedvr2\//, "").replace(/\.safetensors$/, "");

/** 图片超分 (design v25): multipliers offered, and the longest output side ComfyUI on video-pc was tested at (8192² ≈ 29 s). */
export const UP_SCALES = [1.5, 2, 3, 4] as const;
export const UP_MAX_SIDE = 8192;
export const upscaleFits = (d: Dims, k: number): boolean => {
  const o = scaleDims(d, k);
  return Math.max(o.width, o.height) <= UP_MAX_SIDE;
};

/** Refine canvas: each side on H3's 32-pixel grid (the latent is patched 2×2), covering the final size, never below the first pass. */
export function refineCanvas(gen: Dims, final: Dims): Dims {
  const up32 = (n: number) => Math.ceil(n / 32) * 32;
  return { width: Math.max(gen.width, up32(final.width)), height: Math.max(gen.height, up32(final.height)) };
}
