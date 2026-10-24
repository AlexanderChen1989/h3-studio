export const H3 = {
  fl2va: "minimaxh3/minimax_h3_fl2va_pruned_int8_convrot.safetensors",
  ref2va: "minimaxh3/minimax_h3_ref2va_pruned_int8_convrot.safetensors",
  fl2vaW6a8: "minimaxh3/minimax_h3_fl2va_pruned_w6a8.safetensors",
  ref2vaW6a8: "minimaxh3/minimax_h3_ref2va_pruned_w6a8.safetensors",
  textEncoder: "minimaxh3/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
  videoVae: "minimaxh3/minimax_h3_video_vae_fp16.safetensors",
  audioVae: "minimaxh3/minimax_h3_audio_vae_fp32.safetensors",
  i2vTurboLora: "minimaxh3/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors",
  r2vTurboLora: "minimaxh3/minimax_h3_ref2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors",
  /** lightx2v Minimax-h3-Turbo 768p LoRAs (2026-10): 8-step v1.1 and 4-step, sampled euler; the FL2V ones at video shift 6. */
  i2vTurboLora11: "minimaxh3/minimax_h3_fl2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors",
  r2vTurboLora11: "minimaxh3/minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors",
  i2vTurbo4Lora: "minimaxh3/minimax_h3_fl2v_turbo_4step_v1.3_768p_comfyui_bf16.safetensors",
  r2vTurbo4Lora: "minimaxh3/minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors",
  /** FastVideo FastH3-Omni: an 8-step REF2VA-based checkpoint with VSA gates that serves 文生 / 首尾帧 / 引用 alike. */
  omni: "minimaxh3/fasth3_omniref_8step_pruned_int8_convrot.safetensors",
  /** Minimax-h3_Singularity v2 (WarmBloodAban; WAS's pruned int8): a REF2VA-based HDR fine-tune, run under a REF2V speed LoRA. */
  singularity: "minimaxh3/Minimax-h3_Singularity_ref2va_v2_pruned_int8_convrot.safetensors",
  /** The same model in W6A8 (16 GB instead of 21): as fast on the RTX 5090 (2026-10-22), lighter on GPU and RAM. */
  singularityW6a8: "minimaxh3/Minimax-h3_Singularity_ref2va_v2_pruned_w6a8.safetensors",
  fast: "minimaxh3/minimax_h3_fused_refdelta_r1024_turbo8_mystic07_int8_convrot.safetensors",
  /** REF2VA-based few-step LoRA merge (same layout as the fused model); MiniMax_Extender.json runs it at 4 steps. */
  erosMax: "minimaxh3/h3ErosMax_beta4.safetensors",
  /** 8-step turbo ErosMax used by h3director.json (named 10Eros_Max_h3_8stepTURBO_beta6_int8 there); run with VSA sparse attention. */
  erosMax6: "minimaxh3/h3ErosMax_beta6.safetensors",
  /**
   * The same beta6 file under a second name (a hard link on video-pc): Ref2VAVSAGatePatch attaches its gates to the model
   * it patches, so Ref2VA-VSA loads its own copy and plain beta6 keeps running without them.
   */
  erosMax6R2V: "minimaxh3/h3ErosMax_beta6_r2vsa.safetensors",
  /** loras/: the 50 FastH3 VSA coarse gates (to_gate_compress) from barelymining/ComfyUI-MiniMax-H3-FastVideo. */
  fastH3VsaGate: "minimaxh3/fasth3_vsa_gate.safetensors",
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
export const S2_MODEL = "s2-pro-fp8 (auto download)";
/**
 * Ming-3.0-tts 0.5B (inclusionAI, MIT) as converted by Nynxz/ComfyUI-MingTTS: dialogue by cloning a voice's reference
 * clip. ~3 GB loaded, so it stays beside the video models; the VAE also holds the CAM++ speaker encoder cloning needs.
 */
export const MING = { tts: "ming/ming-3.0-tts-0.5b_bf16.safetensors", vae: "ming/ming-3.0_audio_vae.safetensors" } as const;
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
