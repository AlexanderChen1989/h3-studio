import type { Graph, Workflow } from "./types";

export type RtxPostArgs = { video: string; deblur: boolean; width: number; height: number; outputPrefix: string };

/**
 * 后处理 · RTX (Deno Custom Nodes + NVIDIA VFX): LoadVideo → optional same-size Deblur Ultra → High Bitrate (High)
 * upscale straight to width×height (the source × multiplier on the 8-pixel grid) → CreateVideo with the take's own sound,
 * frame rate and bit depth → SaveVideo. Seconds per clip where SeedVR2 takes minutes; it sharpens and enlarges but,
 * unlike SeedVR2, generates no new detail.
 */
export function buildRtxPostGraph(a: RtxPostArgs): Graph {
  if (a.width % 8 || a.height % 8) throw new Error("放大后的尺寸须为 8 的倍数");
  const wf: Workflow = {
    src: { class_type: "LoadVideo", inputs: { file: a.video } },
    parts: { class_type: "GetVideoComponents", inputs: { video: ["src", 0] } },
    rtx: {
      class_type: "DenoRTXVFXVideoFinisher",
      inputs: {
        images: ["parts", 0], first_pass: a.deblur ? "Deblur" : "Off", first_quality: "Ultra", upscale_pass: "High Bitrate", upscale_quality: "High",
        resize_type: "Manual", scale: 2, megapixels: 4, width: a.width, height: a.height, divisible_by: "8", ratio_preset: "16:9", resize_method: "Center Crop (Fill)",
      },
    },
    video: { class_type: "CreateVideo", inputs: { images: ["rtx", 0], audio: ["parts", 1], fps: ["parts", 2], bit_depth: ["parts", 3] } },
    save: { class_type: "SaveVideo", inputs: { video: ["video", 0], filename_prefix: a.outputPrefix, format: "mp4", codec: "h264" } },
  };
  return { workflow: wf, samplerNode: "" };
}
