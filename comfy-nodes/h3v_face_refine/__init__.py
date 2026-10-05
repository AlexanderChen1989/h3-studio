"""H3 视频工坊 · FaceRefine — MiniMax H3 Director's per-segment face refine as a plain graph node.

The Director only exposes face refine as a config pack consumed inside its monolithic node. This node runs
the same pipeline on decoded frames of any H3 graph by calling the Director's own code
(ComfyUI_MiniMaxH3_Director/director/face_refine + its conditioning and sampling helpers):

  YOLO face track (one smoothed track per clip) -> affine crop to the face canvas
  -> r2v conditioning at the canvas (prompt + optional reference images)
  -> VAE-encode the crops into the AV latent -> one low-denoise H3 pass (SigmaShift)
  -> decode -> masked, colour-matched paste back (+ optional fade at continuity seams).

Clips without a detectable face pass through unchanged (reported), so a ticked "人脸修复" never fails a
landscape shot. Any other error (missing detector, bad canvas, OOM) still fails the prompt.
"""
from __future__ import annotations

import importlib
import logging
import sys

import torch

DIRECTOR = "ComfyUI_MiniMaxH3_Director"
NO_FACE = "未检测到人脸"
log = logging.getLogger("h3v_face_refine")


def _director(mod: str):
    if DIRECTOR not in sys.modules:
        raise RuntimeError("H3V FaceRefine 需要已加载的 ComfyUI_MiniMaxH3_Director 自定义节点")
    return importlib.import_module(f"{DIRECTOR}.{mod}")


def _pad_frames(frames: torch.Tensor, length: int) -> torch.Tensor:
    if frames.shape[0] >= length:
        return frames[:length]
    return torch.cat([frames, frames[-1:].expand(length - frames.shape[0], -1, -1, -1)], dim=0)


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

    def refine(self, images, model, clip, vae, audio_vae, prompt, seed, detector, confidence, crop_factor,
               canvas_mode, canvas_width, canvas_height, select, denoise, steps, sampler, scheduler,
               shift_video, shift_audio, paste_region, mask_dilation, feather, colour_match, blend,
               fade_head, fade_tail, ref_image_1=None, ref_image_2=None, ref_image_3=None):
        from nodes import VAEDecode

        pack_mod = _director("director.face_refine.pack")
        track = _director("director.face_refine.track")
        inject = _director("director.face_refine.inject")
        stitch = _director("director.face_refine.stitch")
        align = _director("director.frame_align")
        cond = _director("nodes.conditioning")
        core = _director("director.core_sampling")

        pack = pack_mod.pack_face_refine(
            detector=detector, confidence=confidence, crop_factor=crop_factor, canvas_width=canvas_width,
            canvas_height=canvas_height, canvas_mode=canvas_mode, select=select, denoise=denoise, steps=steps,
            sampler=sampler, scheduler=scheduler, paste_region=paste_region, mask_dilation=mask_dilation,
            feather=feather, colour_match=colour_match, blend=blend,
        )
        base = images[..., :3].contiguous().float().cpu()
        n_src = int(base.shape[0])
        try:
            crops, transform, track_note = track.track_and_crop(base, pack)
        except ValueError as e:
            if NO_FACE in str(e):
                log.info("H3V FaceRefine: no face found, passing the clip through")
                return (images, f"{NO_FACE}，跳过人脸修复")
            raise
        canvas_w, canvas_h = transform["canvas"]
        gen_len = align.minimax_align_frame_count(int(crops.shape[0]))
        crop_in = _pad_frames(crops, gen_len)

        refs = {f"ref_image_{i}": r[:1] for i, r in enumerate((ref_image_1, ref_image_2, ref_image_3)) if r is not None}
        positive, _negative, latent, cond_hint = cond.run_minimax_conditioning(
            clip=clip, vae=vae, audio_vae=audio_vae, prompt=prompt.strip() or "a person, face close-up",
            width=int(canvas_w), height=int(canvas_h), length=int(gen_len), task_key="r2v",
            ref_images=refs or None, ref_videos=None, ref_audios=None, ref_image_size="max",
        )
        latent = inject.inject_video_latent(latent, crop_in, vae)
        sampled = core.sample_single_stage(
            model=model, positive=positive, negative=[], latent=latent, seed=int(seed), cfg=1.0,
            steps=int(pack["steps"]), sampler_name=str(pack["sampler"]), scheduler=str(pack["scheduler"]),
            shift_video=float(shift_video), shift_audio=float(shift_audio), denoise=float(pack["denoise"]),
            phase_name="sample",
        )
        refined = VAEDecode().decode(vae, sampled)[0]
        refined = refined[: int(crops.shape[0]), ..., :3].float().cpu()
        if refined.shape[0] < crops.shape[0]:
            refined = _pad_frames(refined, int(crops.shape[0]))
        out = stitch.stitch_faces(base, refined, transform, pack)[:n_src].contiguous().cpu().float()
        if fade_head or fade_tail:
            out = stitch.fade_stitch_at_seams(out, base, head_frames=int(fade_head), tail_frames=int(fade_tail))
        report = (f"{track_note}; canvas {canvas_w}x{canvas_h}; {pack['sampler']} steps={pack['steps']} "
                  f"denoise={float(pack['denoise']):.2f} | {cond_hint}")
        log.info("H3V FaceRefine: %s", report)
        return (out, report)


NODE_CLASS_MAPPINGS = {"H3VFaceRefine": H3VFaceRefine}
NODE_DISPLAY_NAME_MAPPINGS = {"H3VFaceRefine": "H3V Face Refine (Director)"}
