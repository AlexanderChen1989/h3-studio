import { z } from "zod";
import { videoDims, type Dims, type Ratio, type Res } from "./dims";

/** Motion · 运动连贯: pin the previous segment's tail frames (and audio) at the head of the next one. */
export const MotionSchema = z
  .object({ on: z.boolean(), ctx: z.number().int().min(1).max(64), actx: z.number().int().min(1).max(64) })
  .refine((m) => m.actx <= m.ctx, { message: "audio_context_length 不能大于 context_length", path: ["actx"] });
/** Refine · 精修放大: learned latent upscale + a low-denoise second pass. */
export const RefineSchema = z.object({
  on: z.boolean(),
  scale: z.number().min(1).max(2),
  steps: z.number().int().min(1).max(20),
  denoise: z.number().min(0.05).max(1),
});
export type MotionCfg = z.infer<typeof MotionSchema>;
export type RefineCfg = z.infer<typeof RefineSchema>;

export const DEF_MOTION: MotionCfg = { on: true, ctx: 22, actx: 22 };
export const DEF_REFINE: RefineCfg = { on: false, scale: 1.5, steps: 4, denoise: 0.3 };

type WithSettings = { motion?: Partial<MotionCfg> | null; refine?: Partial<RefineCfg> | null };
export const vMotion = (v: WithSettings): MotionCfg => ({ ...DEF_MOTION, ...(v.motion ?? {}) });
export const vRefine = (v: WithSettings): RefineCfg => ({ ...DEF_REFINE, ...(v.refine ?? {}) });

/** Signature of the Motion / Refine settings a segment was generated with (design vidSig). */
export function genSig(v: WithSettings): string {
  const m = vMotion(v), r = vRefine(v);
  return `${m.on ? `m${m.ctx}/${m.actx}` : "m0"}|${r.on ? `r${r.scale}/${r.steps}/${r.denoise}` : "r0"}`;
}
/** Segments generated before Motion / Refine existed count as default-settings takes. */
export const DEF_SIG = genSig({});

/** Delivered size: the output size, or with Refine on the output size × scale on the 8-pixel grid (design finalWH). */
export function finalDims(ratio: Ratio, res: Res, refine: RefineCfg): Dims {
  const d = videoDims(ratio, res);
  if (!refine.on) return d;
  return { width: Math.round((d.width * refine.scale) / 8) * 8, height: Math.round((d.height * refine.scale) / 8) * 8 };
}

/** Refine canvas: each side on H3's 32-pixel grid (the latent is patched 2×2), covering the final size, never below the first pass. */
export function refineCanvas(gen: Dims, final: Dims): Dims {
  const up32 = (n: number) => Math.ceil(n / 32) * 32;
  return { width: Math.max(gen.width, up32(final.width)), height: Math.max(gen.height, up32(final.height)) };
}
