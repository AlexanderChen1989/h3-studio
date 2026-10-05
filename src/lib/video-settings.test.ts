import { describe, expect, it } from "vitest";
import { genDims } from "./dims";
import { DEF_MOTION, DEF_REFINE, finalDims, MotionSchema, refineCanvas, RefineSchema, segSig, vMotion, vRefine } from "./video-settings";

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
