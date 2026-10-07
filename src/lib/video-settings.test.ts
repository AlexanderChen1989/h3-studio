import { describe, expect, it } from "vitest";
import { genDims } from "./dims";
import { DEF_MOTION, DEF_REFINE, DEF_SV, finalDims, MotionSchema, refineCanvas, RefineSchema, segSig, SV_OPTS, vMotion, vRefine } from "./video-settings";

describe("video Motion / Refine settings", () => {
  it("defaults to Motion context 22 / 22 and Refine off (1.5× · 4 steps · 0.3), as in the design", () => {
    expect(DEF_MOTION).toEqual({ ctx: 22, actx: 22 });
    expect(vMotion({ motion: { on: false, ctx: 39, actx: 22 } as never })).toEqual({ ctx: 39, actx: 22 });
    expect(DEF_REFINE).toEqual({ on: false, method: "latent", scale: 1.5, steps: 4, denoise: 0.3, sv: DEF_SV });
    expect(vMotion({ motion: null })).toEqual(DEF_MOTION);
    expect(vRefine({ refine: { on: true, scale: 2, steps: 6, denoise: 0.4 } })).toEqual({ on: true, method: "latent", scale: 2, steps: 6, denoise: 0.4, sv: DEF_SV });
  });
  it("signs a take per segment (design v9 segSig): Motion only after the first segment and when the segment keeps it on", () => {
    expect(segSig({}, { motion: true }, 0)).toBe("m0|r0");
    expect(segSig({}, { motion: true }, 1)).toBe("m22/22|r0");
    expect(segSig({}, { motion: false }, 2)).toBe("m0|r0");
    expect(segSig({ motion: { ctx: 39, actx: 22 }, refine: { on: true, scale: 1.5, steps: 4, denoise: 0.3 } }, { motion: true }, 1)).toBe("m39/22|r1.5/4/0.3");
  });
  it("validates the ranges the nodes accept; audio context cannot outrun the pinned frames", () => {
    expect(MotionSchema.safeParse({ ctx: 22, actx: 22 }).success).toBe(true);
    expect(MotionSchema.safeParse({ ctx: 65, actx: 22 }).success).toBe(false);
    expect(MotionSchema.safeParse({ ctx: 5, actx: 22 }).error?.issues[0].message).toContain("audio_context_length");
    expect(RefineSchema.safeParse({ on: true, scale: 2.1, steps: 4, denoise: 0.3 }).success).toBe(false);
    expect(RefineSchema.safeParse({ on: true, scale: 1.5, steps: 0, denoise: 0.3 }).success).toBe(false);
    expect(RefineSchema.safeParse({ on: true, scale: 1.5, steps: 4, denoise: 0 }).success).toBe(false);
  });
  it("final size is the output size × scale on the 8-pixel grid (design finalWH)", () => {
    expect(finalDims("16:9", "720P", DEF_REFINE)).toEqual({ width: 1280, height: 720 });
    expect(finalDims("16:9", "720P", { ...DEF_REFINE, on: true })).toEqual({ width: 1920, height: 1080 });
    expect(finalDims("16:9", "480P", { ...DEF_REFINE, on: true })).toEqual({ width: 1288, height: 720 });
  });
  it("refines on the 32-pixel grid (H3 patches the latent 2×2), covering the final size and never below the first pass", () => {
    expect(refineCanvas(genDims("16:9", "720P"), { width: 1920, height: 1080 })).toEqual({ width: 1920, height: 1088 });
    expect(refineCanvas(genDims("16:9", "480P"), { width: 1288, height: 720 })).toEqual({ width: 1312, height: 736 });
    expect(refineCanvas({ width: 1280, height: 736 }, { width: 1280, height: 720 })).toEqual({ width: 1280, height: 736 });
  });
});

describe("Refine · SeedVR2 (design v23, workflow utility_seedvr2_3b_int8_upscale_video)", () => {
  const sv = (x: Partial<typeof DEF_SV> = {}) => ({ ...DEF_REFINE, on: true, method: "seedvr2" as const, sv: { ...DEF_SV, ...x } });
  it("defaults to the reference workflow's parameters (split_latent off, as in the workflow), and fills in what an older video lacks", () => {
    expect(DEF_SV).toEqual({
      scale: 2, seed: 959948902156062, randSeed: false, sampler: "euler", scheduler: "simple", denoise: 1, color: "lab",
      split: false, overlap: 0, unet: "seedvr2/seedvr2_3b_int8_convrot.safetensors", vae: "seedvr2/seedvr2_ema_vae_fp16.safetensors",
    });
    expect(vRefine({ refine: { on: true, method: "seedvr2", sv: { scale: 3 } } as never }).sv).toEqual({ ...DEF_SV, scale: 3 });
  });
  it("only offers the SeedVR2 models installed on video-pc", () => {
    expect(SV_OPTS.unet).toEqual(["seedvr2/seedvr2_3b_int8_convrot.safetensors", "seedvr2/seedvr2_7b_int8_convrot.safetensors"]);
    expect(SV_OPTS.vae).toEqual(["seedvr2/seedvr2_ema_vae_fp16.safetensors"]);
  });
  it("delivers the output size × scale_multiplier on the 8-pixel grid; the latent scale is ignored", () => {
    expect(finalDims("16:9", "720P", { ...sv(), scale: 1 })).toEqual({ width: 2560, height: 1440 });
    expect(finalDims("16:9", "480P", sv({ scale: 1.5 }))).toEqual({ width: 1288, height: 720 });
  });
  it("signs every SeedVR2 parameter (random seed as R), and leaves latent signatures as they were", () => {
    expect(segSig({ refine: sv() }, { motion: true }, 0)).toBe(
      "m0|sv2/959948902156062/euler/simple/1/lab/0/0/seedvr2/seedvr2_3b_int8_convrot.safetensors/seedvr2/seedvr2_ema_vae_fp16.safetensors");
    expect(segSig({ refine: sv({ randSeed: true, seed: 5 }) }, { motion: true }, 0)).toContain("m0|sv2/R/euler");
    expect(segSig({ refine: { ...DEF_REFINE, on: true, sv: { ...DEF_SV, scale: 3 } } }, { motion: true }, 0)).toBe("m0|r1.5/4/0.3");
  });
  it("validates against the nodes: method defaults to latent; models, colors and ranges must be ones ComfyUI takes", () => {
    expect(RefineSchema.parse({ on: true, scale: 1.5, steps: 4, denoise: 0.3 })).toEqual({ ...DEF_REFINE, on: true });
    expect(RefineSchema.safeParse(sv()).success).toBe(true);
    expect(RefineSchema.safeParse(sv({ denoise: 0 })).success).toBe(true);
    expect(RefineSchema.safeParse(sv({ scale: 4.5 })).success).toBe(false);
    expect(RefineSchema.safeParse(sv({ overlap: 17 })).success).toBe(false);
    expect(RefineSchema.safeParse(sv({ color: "foo" as never })).success).toBe(false);
    expect(RefineSchema.safeParse(sv({ unet: "seedvr2/seedvr2_7b_fp8_e4m3fn.safetensors" as never })).success).toBe(false);
  });
});
