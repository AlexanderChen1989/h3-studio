"""H3 视频工坊 · OrionFinish — Orion4D_FXMax's soft-portrait finish (Clarity, then the DCTL tone mapper), a few frames
at a time.

Orion4D's nodes work on the whole batch at once in float32: Clarity peaks at ~13 copies of the frames, the tone mapper at
~8.5. A 15 s 720P clip (362 frames, 3.8 GB a copy) needed ~51 GB on top of the ~40 GB of models ComfyUI keeps in RAM
during a job, and the kernel killed ComfyUI (10 times on 2026-10-28). This node runs the same two Orion4D nodes on
`chunk` frames at a time and writes each result into one output tensor, so the peak is the frames in and out plus one
chunk's working set. Both effects are per frame: the frames come out as the whole-batch nodes make them.

Orion4D_FXMax (github.com/orion4d/Orion4D_FXMax) must be installed: its node classes are taken from ComfyUI's registry
when the node runs, so the order the packs load in does not matter.
"""
from __future__ import annotations

import json

import torch


def _orion(name: str):
    import nodes  # ComfyUI's registry

    cls = nodes.NODE_CLASS_MAPPINGS.get(name)
    if cls is None:
        raise RuntimeError(f"{name} is missing: install Orion4D_FXMax (github.com/orion4d/Orion4D_FXMax)")
    return cls()


def _run(node, frames, settings: str):
    # No unique_id: Orion4D keeps no preview (a downscaled copy of every frame it was given).
    return node.apply(frames, json.loads(settings).get("preset", ""), settings, unique_id=None)[0]


class H3VOrionFinish:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE",),
                "clarity": ("STRING", {"multiline": True, "default": "", "tooltip": "Orion4D_FXMax_Clarity raw_settings (JSON, with its preset)."}),
                "tone": ("STRING", {"multiline": True, "default": "", "tooltip": "Orion4D_FXMax_DCTLToneMapper raw_settings (JSON, with its preset)."}),
                "chunk": ("INT", {"default": 16, "min": 1, "max": 4096, "tooltip": "Frames per pass."}),
            }
        }

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "finish"
    CATEGORY = "h3v"

    def finish(self, images, clarity, tone, chunk):
        clarity_node, tone_node = _orion("Orion4D_FXMax_Clarity"), _orion("Orion4D_FXMax_DCTLToneMapper")
        n, h, w = images.shape[:3]
        out = torch.empty((n, h, w, 3), dtype=torch.float32, device=images.device)
        for i in range(0, n, chunk):
            out[i : i + chunk] = _run(tone_node, _run(clarity_node, images[i : i + chunk], clarity), tone)
        return (out,)


NODE_CLASS_MAPPINGS = {"H3VOrionFinish": H3VOrionFinish}
NODE_DISPLAY_NAME_MAPPINGS = {"H3VOrionFinish": "H3V · Orion4D Finish (chunked)"}
