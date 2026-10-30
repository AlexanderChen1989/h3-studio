#!/usr/bin/env python3
"""Checks a ComfyUI against what H3 视频工坊 sends it (docs/comfyui-setup.md): the node types, and the model files in the
loaders' lists. Read-only (GET /object_info); keep the lists in step with that document.

Usage: python3 scripts/check-comfy.py http://100.64.0.16:8188 [--all]   (--all: also the optional recipes' models)
"""
import json
import sys
import urllib.request

NODES = {
    "core (ComfyUI ≥ 0.42)": [
        "AudioConcat", "BasicGuider", "BasicScheduler", "BlockSparseAttention", "CLIPLoader", "CLIPTextEncode", "ConditioningZeroOut",
        "CreateVideo", "EmptyAudio", "EmptyFlux2LatentImage", "EmptyLatentImage", "GetVideoComponents", "ImageFromBatch", "ImageScale", "JoinImageWithAlpha",
        "KSampler", "KSamplerSelect", "LoadAudio", "LoadImage", "LoadVideo", "LoraLoaderModelOnly", "ManualSigmas",
        "MiniMaxH3AddGuide", "MiniMaxH3ImageToVideo", "MiniMaxH3ReferenceToVideo", "MiniMaxH3SigmaShift", "ModelAttentionBackend",
        "QwenImage21Cache", "RandomNoise", "ResizeImageMaskNode", "SamplerCustomAdvanced", "SaveAudio", "SaveImage",
        "SaveVideo", "SeedVR2Conditioning", "SeedVR2PostProcessing", "SeedVR2Preprocess", "SeedVR2TemporalChunk",
        "SeedVR2TemporalMerge", "SkipLayerGuidanceDiTSimple", "TextEncodeQwenImage21", "TrimAudioDuration", "UNETLoader", "VAEDecode", "VAEDecodeAudio",
        "VAEDecodeTiled", "VAEEncodeTiled", "VAELoader",
    ],
    "comfyui-kjnodes": ["ModelPreviewOverrideKJ", "ImageResizeKJv2", "DiffusionModelLoaderKJ"],
    "ComfyUI-H3-Motion-Context-MultiRef": ["MiniMaxH3MotionContext", "MiniMaxH3MotionContextTrim"],
    "video_pipeline_context": ["VideoPipelineShiftH3Guides"],
    "Comfyui-MMH3-UltimateUpscale": ["MMH3LatentUpscaleWithModelParams", "MMH3UltimateUpscale"],
    "h3v_face_refine (+ ComfyUI_MiniMaxH3_Director)": ["H3VFaceRefine"],
    "h3v_free_memory": ["H3VFreeMemory"],
    "h3v_orion_finish (+ Orion4D_FXMax 7048e84)": ["H3VOrionFinish", "Orion4D_FXMax_Clarity", "Orion4D_FXMax_DCTLToneMapper"],
    "deno-custom-nodes": ["DenoRTXVFXEasyUpscale", "DenoRTXVFXVideoFinisher"],
    "ComfyUI_Nvidia_VFX_Nodes ≥ 0.2.1 (nvidia-vfx ≥ 0.2)": ["RTXVideoFrameGeneration"],
    "ComfyUI-Drama3 (67a733a)": ["Drama3Loader", "Drama3CodecLoader", "Drama3Generate", "Drama3Decode"],
    "ComfyUI-MingTTS (55cfe4f, as custom_nodes/ComfyUI-Ming)": ["MingReferenceVoice", "MingTTS"],
    "ComfyUI-Ref2VA-VSA (optional recipe)": ["Ref2VAVSAGatePatch"],
}

# (loader, input) → the files the factory recipes need there; OPTIONAL: other recipes in 配置管理 · 工作流.
REQUIRED = {
    ("UNETLoader", "unet_name"): [
        "minimaxh3/minimax_h3_fl2va_pruned_int8_convrot.safetensors", "minimaxh3/minimax_h3_ref2va_pruned_int8_convrot.safetensors",
        "minimaxh3/fasth3_omniref_8step_pruned_int8_convrot.safetensors", "qwenimg21/qwen_image_2.1_int8_convrot.safetensors",
        "seedvr2/seedvr2_3b_int8_convrot.safetensors", "moss/moss_image_sft_int8_convrot.safetensors",
        "ming/ming-3.0-tts-0.5b_bf16.safetensors",
    ],
    ("CLIPLoader", "clip_name"): [
        "minimaxh3/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", "qwenimg21/qwen3vl_8b_int8_convrot.safetensors", "moss/qwen3.5_9b_int8_convrot.safetensors",
    ],
    ("VAELoader", "vae_name"): [
        "minimaxh3/minimax_h3_video_vae_fp16.safetensors", "minimaxh3/minimax_h3_audio_vae_fp32.safetensors",
        "qwenimg21/qwen_image_2.1_vae_bf16.safetensors", "seedvr2/seedvr2_ema_vae_fp16.safetensors", "moss/full_encoder_small_decoder.safetensors",
        "ming/ming-3.0_audio_vae.safetensors",
    ],
    ("Drama3Loader", "model_name"): ["drama3/drama3_fp8experts_bf16.safetensors"],
    ("Drama3CodecLoader", "codec_name"): ["drama3_codec.safetensors"],
    ("LoraLoaderModelOnly", "lora_name"): [
        "moss/moss_sft_destripe_top64_bf16.safetensors",
    ],
    ("MMH3LatentUpscaleWithModelParams", "model_name"): ["minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors"],
    ("ModelPreviewOverrideKJ", "tiny_vae"): ["taeh3.safetensors"],
}
OPTIONAL = {
    ("UNETLoader", "unet_name"): [
        "minimaxh3/minimax_h3_fl2va_pruned_w6a8.safetensors", "minimaxh3/minimax_h3_ref2va_pruned_w6a8.safetensors",
        "minimaxh3/Minimax-h3_Singularity_ref2va_v2_pruned_int8_convrot.safetensors", "minimaxh3/Minimax-h3_Singularity_ref2va_v2_pruned_w6a8.safetensors",
        "minimaxh3/h3ErosMax_beta4.safetensors",
        "minimaxh3/h3ErosMax_beta6.safetensors", "minimaxh3/h3ErosMax_beta6_r2vsa.safetensors",
        "minimaxh3/Minimax-h3_Singularity_x_10Eros-Max_PRISM_int8.safetensors",
        "qwenimg21/qwen_image_2.1_bf16.safetensors", "krea2/krea2_turbo_int8_convrot.safetensors",
        "krea2/moodyKrea2MixUncensoredV8SEGoes_v80_int8.safetensors", "seedvr2/seedvr2_7b_int8_convrot.safetensors",
        "seedvr2/seedvr2_7b_sharp_int8_convrot.safetensors", "seedvr2/seedvr2_7b_sharp_nvfp4.safetensors",
    ],
    ("DiffusionModelLoaderKJ", "model_name"): ["minimaxh3/minimax_h3_fused_refdelta_r1024_turbo8_mystic07_int8_convrot.safetensors"],
    ("CLIPLoader", "clip_name"): ["krea2/qwen3-vl-4b-heretic_mxfp8.safetensors", "moss/qwen3.5_9b_ultra_uncensored_heretic_int8_convrot.safetensors"],
    ("VAELoader", "vae_name"): ["krea2/qwen_image_vae.safetensors"],
    ("LoraLoaderModelOnly", "lora_name"): [
        "minimaxh3/minimax_h3_fl2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors", "minimaxh3/minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors",
        "minimaxh3/pika_h3_flex_fl2va_comfy_bf16.safetensors", "minimaxh3/pika_h3_flex_ref2va_comfy_bf16.safetensors",
        "minimaxh3/minimax_h3_fl2v_turbo_4step_v1.3_768p_comfyui_bf16.safetensors", "minimaxh3/minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors",
        "minimaxh3/fasth3_vsa_gate.safetensors", "qwenimg21/p_qwen_image_2.1_8step_v0.1.safetensors",
        "qwenimg21/bfs_head_v1.1_qwen_2.1.safetensors", "krea2/realism_engine_krea2_v3.1.safetensors",
        "krea2/Krea2_TextFusion_Refusal_Reduction.safetensors", "krea2/krea2_better_p_poses_v4.2.1.safetensors",
        "moss/8-steps-dmd2-lora.safetensors",
    ],
}


def options(spec):
    """A combo input's choices, in the classic ([choices], {...}) or the v3 ("COMBO", {"options": [...]}) form."""
    if isinstance(spec, list) and spec and isinstance(spec[0], list):
        return spec[0]
    if isinstance(spec, list) and len(spec) > 1 and isinstance(spec[1], dict):
        return spec[1].get("options", [])
    return []


def main():
    base = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://127.0.0.1:8188"
    info = json.load(urllib.request.urlopen(f"{base}/object_info", timeout=60))
    missing = 0
    print(f"ComfyUI {base}\n\n节点")
    for pkg, names in NODES.items():
        lacking = [n for n in names if n not in info]
        missing += len(lacking) if "optional" not in pkg else 0
        print(f"  {'✗' if lacking else '✓'} {pkg}" + (f"  缺：{', '.join(lacking)}" if lacking else ""))
    groups = [("出厂配方的模型", REQUIRED, True)] + ([("其他配方的模型（可选）", OPTIONAL, False)] if "--all" in sys.argv else [])
    for title, table, counts in groups:
        print(f"\n{title}")
        for (node, field), files in table.items():
            inputs = info.get(node, {}).get("input", {})
            have = set(options(inputs.get("required", {}).get(field) or inputs.get("optional", {}).get(field)))
            for f in files:
                ok = f in have
                missing += 0 if ok or not counts else 1
                print(f"  {'✓' if ok else '✗'} {f}")
    print("\n未覆盖：face_yolov8m.pt（models/ultralytics/bbox/）需在机器上确认。")
    print(f"\n{'全部就绪' if not missing else f'缺 {missing} 项（不含可选）'}")
    sys.exit(1 if missing else 0)


if __name__ == "__main__":
    main()
