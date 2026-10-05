import type { Workflow } from "./types";

/** 2K output: pixel-space RTX VSR on the decoded frames, before CreateVideo. */
export function addRtxUpscale(wf: Workflow, decodeId: string, videoId: string, to: { width: number; height: number }): void {
  wf.rtx = {
    class_type: "RTXVideoSuperResolution",
    inputs: { images: [decodeId, 0], resize_type: "target dimensions", "resize_type.width": to.width, "resize_type.height": to.height, quality: "ULTRA" },
  };
  wf[videoId].inputs.images = ["rtx", 0];
}
