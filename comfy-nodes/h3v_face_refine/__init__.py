"""H3 视频工坊 · FaceRefine — MiniMax H3 Director's per-segment face refine as a plain graph node.

The node definition (inputs) lives here; the pipeline is in impl.py, loaded fresh on every execution so it can be
fixed without restarting ComfyUI. See impl.py for what the pass does.
"""
from __future__ import annotations

import importlib.util
import os

_IMPL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "impl.py")


def _impl():
    spec = importlib.util.spec_from_file_location("h3v_face_refine_impl", _IMPL)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class H3VFaceRefine:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE", {"tooltip": "Decoded H3 clip frames [N,H,W,C]."}),
                "model": ("MODEL",),
                "clip": ("CLIP",),
                "vae": ("VAE", {"tooltip": "MiniMax H3 video VAE."}),
                "audio_vae": ("VAE", {"tooltip": "MiniMax H3 audio VAE (r2v conditioning needs it; the face pass audio is discarded)."}),
                "prompt": ("STRING", {"multiline": True, "default": ""}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xFFFFFFFFFFFFFFFF}),
                "detector": ("STRING", {"default": "face_yolov8m.pt"}),
                "confidence": ("FLOAT", {"default": 0.35, "min": 0.05, "max": 0.95, "step": 0.01}),
                "crop_factor": ("FLOAT", {"default": 2.5, "min": 1.2, "max": 8.0, "step": 0.1}),
                "canvas_mode": (["manual", "auto_capped_768"], {"default": "manual"}),
                "canvas_width": ("INT", {"default": 768, "min": 128, "max": 1344, "step": 32}),
                "canvas_height": ("INT", {"default": 768, "min": 128, "max": 1344, "step": 32}),
                "select": (["largest_face", "centre_most"], {"default": "largest_face"}),
                "denoise": ("FLOAT", {"default": 0.40, "min": 0.02, "max": 1.0, "step": 0.01}),
                "steps": ("INT", {"default": 8, "min": 1, "max": 50}),
                "sampler": ("STRING", {"default": "euler"}),
                "scheduler": ("STRING", {"default": "simple"}),
                "shift_video": ("FLOAT", {"default": 12.0, "min": 0.01, "max": 100.0, "step": 0.01}),
                "shift_audio": ("FLOAT", {"default": 3.0, "min": 0.01, "max": 100.0, "step": 0.01}),
                "paste_region": (["face_only", "face_ellipse", "full_crop"], {"default": "face_only"}),
                "mask_dilation": ("INT", {"default": 16, "min": 0, "max": 256}),
                "feather": ("INT", {"default": 24, "min": 0, "max": 256}),
                "colour_match": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01}),
                "blend": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01}),
                "fade_head": ("INT", {"default": 0, "min": 0, "max": 64, "tooltip": "Frames faded back to the unrefined clip at the start (Motion seam)."}),
                "fade_tail": ("INT", {"default": 0, "min": 0, "max": 64}),
            },
            "optional": {
                "ref_image_1": ("IMAGE",),
                "ref_image_2": ("IMAGE",),
                "ref_image_3": ("IMAGE",),
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("images", "report")
    FUNCTION = "refine"
    CATEGORY = "H3 视频工坊"
    DESCRIPTION = "MiniMax H3 Director face refine on decoded frames: track, crop, re-sample at low denoise, paste back."

    def refine(self, **kwargs):
        return _impl().refine(**kwargs)


NODE_CLASS_MAPPINGS = {"H3VFaceRefine": H3VFaceRefine}
NODE_DISPLAY_NAME_MAPPINGS = {"H3VFaceRefine": "H3V Face Refine (Director)"}
