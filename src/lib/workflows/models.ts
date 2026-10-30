export const H3 = {
  fl2va: "minimaxh3/minimax_h3_fl2va_pruned_int8_convrot.safetensors",
  ref2va: "minimaxh3/minimax_h3_ref2va_pruned_int8_convrot.safetensors",
  fl2vaW6a8: "minimaxh3/minimax_h3_fl2va_pruned_w6a8.safetensors",
  ref2vaW6a8: "minimaxh3/minimax_h3_ref2va_pruned_w6a8.safetensors",
  textEncoder: "minimaxh3/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
  videoVae: "minimaxh3/minimax_h3_video_vae_fp16.safetensors",
  audioVae: "minimaxh3/minimax_h3_audio_vae_fp32.safetensors",
  /** lightx2v Minimax-h3-Turbo 8-step v1.1 768p LoRAs (2026-10-20), sampled euler; the FL2V one at video shift 6. */
  i2vTurboLora11: "minimaxh3/minimax_h3_fl2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors",
  r2vTurboLora11: "minimaxh3/minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors",
  /** lightx2v REF2V 8-step v1.0 768p (2026-09): users found it sharper than v1.1 in 引用. */
  r2vTurboLora10: "minimaxh3/minimax_h3_ref2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors",
  /** Pika-Labs/Pika-H3-Flex comfy/loras (2026-10): the 6-step post-trained H3, a LoRA per base (FL2VA, Ref2VA). */
  pikaFl2va: "minimaxh3/pika_h3_flex_fl2va_comfy_bf16.safetensors",
  pikaRef2va: "minimaxh3/pika_h3_flex_ref2va_comfy_bf16.safetensors",
  /** FastVideo FastH3-Omni (HF FastVideo/FastH3-Omni-Comfy): the 8-step REF2VA student (PDD heads, VSA gates), for 引用. */
  omni: "minimaxh3/fasth3_omniref_8step_pruned_int8_convrot.safetensors",
  /** FastVideo FastH3 8-step V2 (HF FastVideo/FastVideo-FastH3-Comfy): distilled for 文生 and 首尾帧 only, with VSA gates. */
  fastV2: "minimaxh3/fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors",
  /** OliviaRossi/Minimax-h3_Singularity-x-10Eros-Max_PRISM (int8): Singularity v2 merged with 10Eros-Max beta6 (8-step turbo). */
  prism: "minimaxh3/Minimax-h3_Singularity_x_10Eros-Max_PRISM_int8.safetensors",
  /** TenStrip 10Eros-Max 8-step TURBO beta6 (named 10Eros_Max_h3_8stepTURBO_beta6_int8 there); run with VSA sparse attention. */
  erosMax6: "minimaxh3/h3ErosMax_beta6.safetensors",
  /** latent_upscale_models/: the learned H3 3D latent upscaler the Extender's Refine uses (loaded by MMH3 UltimateUpscale). */
  latentUpscaler: "minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors",
} as const;
export const QWEN = {
  unet: "qwenimg21/qwen_image_2.1_int8_convrot.safetensors",
  clip: "qwenimg21/qwen3vl_8b_int8_convrot.safetensors",
  vae: "qwenimg21/qwen_image_2.1_vae_bf16.safetensors",
} as const;
/** "Krea 2 Turbo Free": alternate base model with its single LoRA, sampled 10 steps euler (same encoder). */
export const KREA2_FREE = {
  unet: "krea2/moodyKrea2MixUncensoredV8SEGoes_v80_int8.safetensors",
  lora: "krea2/krea2_better_p_poses_v4.2.1.safetensors",
  loraStrength: 0.6,
  steps: 10,
  sampler: "euler",
} as const;
/**
 * Fish Audio Drama 3 (PedroMarinhoDev/ComfyUI-Drama3), FP8 experts: AI 设计音色 from a description. Its experts sit in
 * ~39 GB of pinned RAM while loaded, so it never shares memory with a video model.
 */
export const DRAMA3 = { model: "drama3/drama3_fp8experts_bf16.safetensors", codec: "drama3_codec.safetensors" } as const;
/**
 * MOSS-Image (OpenMOSS, 5B DiT) SFT, Comfy-Org's INT8 repack, with the Qwen3.5 9B text encoder and the Flux2 VAE with
 * the small decoder (video-pc's names). The heretic encoder is the one video-pc's own moss-image workflows use; the DMD2
 * LoRA is the community 8-step distillation of SFT.
 */
export const MOSS = {
  unet: "moss/moss_image_sft_int8_convrot.safetensors",
  clip: "moss/qwen3.5_9b_int8_convrot.safetensors",
  clipHeretic: "moss/qwen3.5_9b_ultra_uncensored_heretic_int8_convrot.safetensors",
  vae: "moss/full_encoder_small_decoder.safetensors",
  dmd2Lora: "moss/8-steps-dmd2-lora.safetensors",
  /** nynxz/MOSS-Image: subtracts the 64 SFT-vs-Base directions that paint SFT's vertical colour stripes (1.9 MB). */
  destripeLora: "moss/moss_sft_destripe_top64_bf16.safetensors",
  negative: "ugly, worst quality, bad anatomy, watermark, jpeg artifact, blur",
} as const;
export const KREA2 = {
  unet: "krea2/krea2_turbo_int8_convrot.safetensors",
  clip: "krea2/qwen3-vl-4b-heretic_mxfp8.safetensors",
  vae: "krea2/qwen_image_vae.safetensors",
  lora: "krea2/realism_engine_krea2_v3.1.safetensors",
  loraTextFusion: "krea2/Krea2_TextFusion_Refusal_Reduction.safetensors",
} as const;
/** video-pc headswap.json: Qwen 2.1 bf16 with the 8-step speed LoRA and the bfs head-swap LoRA. */
export const HEADSWAP = {
  unet: "qwenimg21/qwen_image_2.1_bf16.safetensors",
  speedLora: "qwenimg21/p_qwen_image_2.1_8step_v0.1.safetensors",
  headLora: "qwenimg21/bfs_head_v1.1_qwen_2.1.safetensors",
} as const;
