import { describe, expect, it } from "vitest";
import { genDims } from "./dims";
import { DEF_MOTION, DEF_REFINE, DEF_SV, defaultPostScale, finalDims, fit1080Scale, postSizeLevel, MOTION_CTX, MotionSchema, refineCanvas, RefineSchema, SeedVR2Schema, segSig, SV_OPTS, UP_SCALES, upscaleFits, vMotion, vRefine } from "./video-settings";

describe("video Motion / Refine settings", () => {
  it("defaults to Motion context 22 / 22 and Refine off (1.5× · 4 steps · 0.3), as in the design", () => {
    expect(DEF_MOTION).toEqual({ ctx: 22, actx: 22 });
    expect(vMotion({ motion: { on: false, ctx: 39, actx: 22 } as never })).toEqual({ ctx: 39, actx: 22 });
    expect(DEF_REFINE).toEqual({ on: false, scale: 1.5, steps: 4, denoise: 0.3 });
    expect(vMotion({ motion: null })).toEqual(DEF_MOTION);
    expect(vRefine({ refine: { on: true, scale: 2, steps: 6, denoise: 0.4 } })).toEqual({ on: true, scale: 2, steps: 6, denoise: 0.4 });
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
  it("context_length is an H3 clip length (17k+5): 5 / 22 / 39 / 56; stored values from before snap to the nearest", () => {
    expect(MOTION_CTX).toEqual([5, 22, 39, 56]);
    for (const ctx of MOTION_CTX) expect(MotionSchema.safeParse({ ctx, actx: Math.min(ctx, 22) }).success).toBe(true);
    expect(MotionSchema.safeParse({ ctx: 30, actx: 22 }).error?.issues[0].message).toBe("context_length 只能是 5 / 22 / 39 / 56 帧");
    expect(vMotion({ motion: { ctx: 30, actx: 30 } })).toEqual({ ctx: 22, actx: 22 });
    expect(vMotion({ motion: { ctx: 31, actx: 10 } })).toEqual({ ctx: 39, actx: 10 });
    expect(vMotion({ motion: { ctx: 64, actx: 64 } })).toEqual({ ctx: 56, actx: 56 });
    expect(vMotion({ motion: { ctx: 1, actx: 1 } })).toEqual({ ctx: 5, actx: 1 });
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

describe("Refine is latent only; SeedVR2 is a 后处理 step (design v24)", () => {
  it("drops the v23 in-generation SeedVR2 fields from stored and incoming Refine", () => {
    const v23 = { on: true, method: "seedvr2", scale: 1.5, steps: 4, denoise: 0.3, sv: { ...DEF_SV, scale: 3 } };
    expect(vRefine({ refine: v23 as never })).toEqual({ on: true, scale: 1.5, steps: 4, denoise: 0.3 });
    expect(RefineSchema.parse(v23)).toEqual({ on: true, scale: 1.5, steps: 4, denoise: 0.3 });
    expect(finalDims("16:9", "720P", vRefine({ refine: v23 as never }))).toEqual({ width: 1920, height: 1080 });
    expect(segSig({ refine: v23 as never }, { motion: true }, 0)).toBe("m0|r1.5/4/0.3");
  });
  it("后处理 defaults to the reference workflow's parameters, except split_latent on with 2 latent frames of overlap", () => {
    // Unsplit, 5 s 720P at ×2 (2560×1440) nearly fills the 32 GB GPU on video-pc (out of memory in tests, 2026-10-22).
    expect(DEF_SV).toEqual({
      scale: 2, seed: 959948902156062, randSeed: false, sampler: "euler", scheduler: "simple", denoise: 1, color: "lab",
      split: true, overlap: 2, unet: "seedvr2/seedvr2_3b_int8_convrot.safetensors", vae: "seedvr2/seedvr2_ema_vae_fp16.safetensors",
    });
  });
  it("only offers the SeedVR2 models installed on video-pc", () => {
    expect(SV_OPTS.unet).toEqual([
      "seedvr2/seedvr2_3b_int8_convrot.safetensors", "seedvr2/seedvr2_7b_int8_convrot.safetensors",
      "seedvr2/seedvr2_7b_sharp_int8_convrot.safetensors", "seedvr2/seedvr2_7b_sharp_nvfp4.safetensors",
    ]);
    expect(SV_OPTS.vae).toEqual(["seedvr2/seedvr2_ema_vae_fp16.safetensors"]);
  });
  it("图片超分 (design v25) offers ×1.5–×4 up to 8192 px on the long side (tested on video-pc's 5090)", () => {
    expect(UP_SCALES).toEqual([1.5, 2, 3, 4]);
    expect(upscaleFits({ width: 2048, height: 1152 }, 4)).toBe(true);
    expect(upscaleFits({ width: 2049, height: 1152 }, 4)).toBe(false);
    expect(upscaleFits({ width: 1152, height: 2730 }, 3)).toBe(true);
  });
  it("validates 后处理 parameters against the nodes: models, colors and ranges must be ones ComfyUI takes", () => {
    const sv = (x: Partial<typeof DEF_SV> = {}) => ({ ...DEF_SV, ...x });
    expect(SeedVR2Schema.safeParse(sv()).success).toBe(true);
    expect(SeedVR2Schema.safeParse(sv({ denoise: 0 })).success).toBe(true);
    expect(SeedVR2Schema.safeParse(sv({ unet: "seedvr2/seedvr2_7b_sharp_nvfp4.safetensors" as never })).success).toBe(true);
    expect(SeedVR2Schema.safeParse(sv({ scale: 4.5 })).success).toBe(false);
    expect(SeedVR2Schema.safeParse(sv({ overlap: 17 })).success).toBe(false);
    expect(SeedVR2Schema.safeParse(sv({ color: "foo" as never })).success).toBe(false);
    expect(SeedVR2Schema.safeParse(sv({ unet: "seedvr2/seedvr2_7b_fp8_e4m3fn.safetensors" as never })).success).toBe(false);
  });
});

describe("后处理 size lines by pixel count: 1080p (1920×1080) and 2K (2560×1440)", () => {
  it("1080p: the largest multiplier keeping the take within 1920×1080 pixels on the 8-pixel grid, never below ×1", () => {
    expect(fit1080Scale({ width: 1280, height: 720 })).toBe(1.5);
    expect(fit1080Scale({ width: 720, height: 1280 })).toBe(1.5);
    expect(fit1080Scale({ width: 1112, height: 832 })).toBe(1.49); // → 1656×1240, 2.05 MP
    expect(fit1080Scale({ width: 640, height: 360 })).toBe(3);
    expect(fit1080Scale({ width: 1920, height: 1080 })).toBe(1);
    expect(fit1080Scale({ width: 2560, height: 1440 })).toBe(1);
  });
  it("defaults to the smaller of ×2 and 1080p", () => {
    expect(defaultPostScale({ width: 1280, height: 720 })).toBe(1.5);
    expect(defaultPostScale({ width: 1112, height: 832 })).toBe(1.49);
    expect(defaultPostScale({ width: 640, height: 360 })).toBe(2);
    expect(defaultPostScale({ width: 2560, height: 1440 })).toBe(1);
  });
  it("is fine up to 1080p's pixels, warns up to 2K's, and is over beyond", () => {
    expect(postSizeLevel({ width: 1920, height: 1080 })).toBe("ok");
    expect(postSizeLevel({ width: 1656, height: 1240 })).toBe("ok");
    expect(postSizeLevel({ width: 2224, height: 1664 })).toBe("over");
    expect(postSizeLevel({ width: 2560, height: 1440 })).toBe("warn");
    expect(postSizeLevel({ width: 1440, height: 2560 })).toBe("warn");
    expect(postSizeLevel({ width: 2568, height: 1448 })).toBe("over");
  });
});
