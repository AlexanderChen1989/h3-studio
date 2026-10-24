import type { Graph, Link, Workflow } from "./types";

/**
 * 插帧 (Comfy-Org ComfyUI_Nvidia_VFX_Nodes ≥ 0.2.1 with nvidia-vfx ≥ 0.2): RTX Video Frame Generation doubles the frame
 * rate. On video-pc's RTX 5090 (2026-10-24) a 5 s 720P take took 1.5 s; dropping every other frame and generating it
 * back, HIGH kept a running dog's legs sharp where MEDIUM and RIFE 4.26 ghosted them. Cuts are detected and not blended.
 */
export const FRAME_GEN = {
  generation_type: "frame rate multiplier", "generation_type.multiplier": 2, mode: "HIGH",
  automatic_shot_change_detection: true, shot_change: false, image_encoding: "8-bit RGB",
} as const;

/** Adds the frame generation after `images`; the video then runs at twice the take's frame rate. */
export function addFrameGeneration(wf: Workflow, images: Link): Link {
  wf.fg = { class_type: "RTXVideoFrameGeneration", inputs: { images, ...FRAME_GEN } };
  return ["fg", 0];
}

export type FrameGenArgs = { video: string; fps: number; outputPrefix: string };

/** 后处理 · 插帧 alone: LoadVideo → frame generation → CreateVideo at 2 × fps with the take's sound and bit depth. */
export function buildFrameGenGraph(a: FrameGenArgs): Graph {
  const wf: Workflow = {
    src: { class_type: "LoadVideo", inputs: { file: a.video } },
    parts: { class_type: "GetVideoComponents", inputs: { video: ["src", 0] } },
  };
  const images = addFrameGeneration(wf, ["parts", 0]);
  wf.video = { class_type: "CreateVideo", inputs: { images, audio: ["parts", 1], fps: a.fps * 2, bit_depth: ["parts", 3] } };
  wf.save = { class_type: "SaveVideo", inputs: { video: ["video", 0], filename_prefix: a.outputPrefix, format: "mp4", codec: "h264" } };
  return { workflow: wf, samplerNode: "" };
}
