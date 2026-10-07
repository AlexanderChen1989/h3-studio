import { z } from "zod";
import { videoDims, type Dims, type Ratio, type Res } from "./dims";

/**
 * Motion · 运动衔接参数 (per video): how much of the previous segment's tail (frames / audio) a segment pins at its
 * head. Whether a segment connects at all is its own `motion` flag (design v9); the first segment never does.
 */
export const MotionSchema = z
  .object({ ctx: z.number().int().min(1).max(64), actx: z.number().int().min(1).max(64) })
  .refine((m) => m.actx <= m.ctx, { message: "audio_context_length 不能大于 context_length", path: ["actx"] });
/**
 * Refine · SeedVR2 (design v23): the video-pc workflow utility_seedvr2_3b_int8_upscale_video run on the decoded frames.
 * Model lists are what video-pc has installed (the design also lists fp16 / fp8 / sharp variants that are not there).
 */
export const SV_OPTS = {
  sampler: ["euler", "euler_ancestral", "heun", "dpmpp_2m", "dpmpp_sde", "uni_pc"],
  scheduler: ["simple", "normal", "karras", "exponential", "sgm_uniform", "beta"],
  color: ["lab", "wavelet", "adain", "none"],
  unet: ["seedvr2/seedvr2_3b_int8_convrot.safetensors", "seedvr2/seedvr2_7b_int8_convrot.safetensors"],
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
export const DEF_SV: SeedVR2Cfg = {
  scale: 2, seed: 959948902156062, randSeed: false, sampler: "euler", scheduler: "simple", denoise: 1, color: "lab",
  split: false, overlap: 0, unet: "seedvr2/seedvr2_3b_int8_convrot.safetensors", vae: "seedvr2/seedvr2_ema_vae_fp16.safetensors",
};

/** Refine · 精修放大: learned latent upscale + a low-denoise second pass, or SeedVR2 on the decoded frames (`method`). */
export const RefineSchema = z.object({
  on: z.boolean(),
  method: z.enum(["latent", "seedvr2"]).default("latent"),
  scale: z.number().min(1).max(2),
  steps: z.number().int().min(1).max(20),
  denoise: z.number().min(0.05).max(1),
  sv: SeedVR2Schema.default(DEF_SV),
});
export type MotionCfg = z.infer<typeof MotionSchema>;
export type RefineCfg = z.infer<typeof RefineSchema>;
/** Refine as callers may write it: `method` / `sv` fall back to the defaults (pre-v23 shape). */
export type RefineInput = z.input<typeof RefineSchema>;

export const DEF_MOTION: MotionCfg = { ctx: 22, actx: 22 };
export const DEF_REFINE: RefineCfg = { on: false, method: "latent", scale: 1.5, steps: 4, denoise: 0.3, sv: DEF_SV };

type StoredRefine = Partial<Omit<RefineCfg, "sv">> & { sv?: Partial<SeedVR2Cfg> };
type WithSettings = { motion?: Partial<MotionCfg> | null; refine?: StoredRefine | null };
export function vMotion(v: WithSettings): MotionCfg {
  const { ctx, actx } = { ...DEF_MOTION, ...(v.motion ?? {}) }; // drops the pre-v9 per-video `on`
  return { ctx, actx };
}
/** Stored Refine with defaults filled in; videos from before design v23 have neither `method` nor `sv`. */
export function vRefine(v: WithSettings): RefineCfg {
  const r = v.refine ?? {};
  return { ...DEF_REFINE, ...r, sv: { ...DEF_SV, ...(r.sv ?? {}) } };
}
const isSeedVR2 = (r: RefineCfg) => r.on && r.method === "seedvr2";

/** Whether a segment pins the previous one: not the first, and not turned off in the segment editor. */
export const connects = (seg: { motion: boolean }, index: number): boolean => index > 0 && seg.motion;

/**
 * Signature of the settings a take was generated with (design v9 segSig): the segment's Motion connection and the
 * video's Refine. Takes from before Motion / Refine existed are compared as `segSig({}, seg, index)` (defaults).
 */
export function segSig(v: WithSettings, seg: { motion: boolean }, index: number): string {
  const m = vMotion(v), r = vRefine(v), s = r.sv;
  const refine = !r.on ? "r0"
    : isSeedVR2(r) ? `sv${[s.scale, s.randSeed ? "R" : s.seed, s.sampler, s.scheduler, s.denoise, s.color, s.split ? 1 : 0, s.overlap, s.unet, s.vae].join("/")}`
    : `r${r.scale}/${r.steps}/${r.denoise}`;
  return `${connects(seg, index) ? `m${m.ctx}/${m.actx}` : "m0"}|${refine}`;
}

/** Delivered size: the output size, or with Refine on the output size × scale (SeedVR2: scale_multiplier) on the 8-pixel grid (design finalWH). */
export function finalDims(ratio: Ratio, res: Res, refine: RefineCfg): Dims {
  const d = videoDims(ratio, res);
  if (!refine.on) return d;
  const k = isSeedVR2(refine) ? refine.sv.scale : refine.scale;
  return { width: Math.round((d.width * k) / 8) * 8, height: Math.round((d.height * k) / 8) * 8 };
}

/** Refine canvas: each side on H3's 32-pixel grid (the latent is patched 2×2), covering the final size, never below the first pass. */
export function refineCanvas(gen: Dims, final: Dims): Dims {
  const up32 = (n: number) => Math.ceil(n / 32) * 32;
  return { width: Math.max(gen.width, up32(final.width)), height: Math.max(gen.height, up32(final.height)) };
}
