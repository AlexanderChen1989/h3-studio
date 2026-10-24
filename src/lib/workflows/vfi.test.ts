import { describe, expect, it } from "vitest";
import { buildRtxPostGraph } from "./rtx";
import { buildPostGraph, type SeedVR2Args } from "./seedvr2";
import { buildFrameGenGraph, FRAME_GEN } from "./vfi";

const fg = (images: [string, number]) => ({ class_type: "RTXVideoFrameGeneration", inputs: { images, ...FRAME_GEN } });

describe("插帧 · RTX Video Frame Generation", () => {
  it("doubles the frame rate in HIGH mode, which kept fast motion sharp where MEDIUM and RIFE ghosted (video-pc 2026-10-24)", () => {
    expect(FRAME_GEN).toEqual({
      generation_type: "frame rate multiplier", "generation_type.multiplier": 2, mode: "HIGH",
      automatic_shot_change_detection: true, shot_change: false, image_encoding: "8-bit RGB",
    });
  });

  it("alone: the take's frames, interpolated, at twice its frame rate with its own sound", () => {
    const { workflow: wf, samplerNode } = buildFrameGenGraph({ video: "h3v_jb_1_src.mp4", fps: 24, outputPrefix: "h3v/jb_1" });
    expect(samplerNode).toBe("");
    expect(wf.src).toEqual({ class_type: "LoadVideo", inputs: { file: "h3v_jb_1_src.mp4" } });
    expect(wf.fg).toEqual(fg(["parts", 0]));
    expect(wf.video.inputs).toEqual({ images: ["fg", 0], audio: ["parts", 1], fps: 48, bit_depth: ["parts", 3] });
    expect(wf.save.inputs).toMatchObject({ video: ["video", 0], filename_prefix: "h3v/jb_1" });
  });

  it("after the RTX upscale, and after SeedVR2's crop; without it both keep the take's frame rate", () => {
    const rtx = { video: "v.mp4", deblur: true, width: 1920, height: 1080, outputPrefix: "p" };
    const r = buildRtxPostGraph({ ...rtx, interp: true, fps: 24 }).workflow;
    expect(r.fg).toEqual(fg(["rtx", 0]));
    expect(r.video.inputs).toMatchObject({ images: ["fg", 0], fps: 48 });
    expect(buildRtxPostGraph(rtx).workflow.video.inputs).toMatchObject({ images: ["rtx", 0], fps: ["parts", 2] });

    const sv: SeedVR2Args = { scale: 2, seed: 1, sampler: "euler", scheduler: "simple", denoise: 1, color: "lab", split: true, overlap: 2, unet: "u", vae: "v" };
    const post = { video: "v.mp4", sv, width: 2560, height: 1440, outputPrefix: "p" };
    const s = buildPostGraph({ ...post, interp: true, fps: 24 }).workflow;
    expect(s.fg).toEqual(fg(["fit", 0]));
    expect(s.video.inputs).toMatchObject({ images: ["fg", 0], fps: 48 });
    expect(buildPostGraph(post).workflow.fg).toBeUndefined();
  });
});
