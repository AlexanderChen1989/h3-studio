import { KREA2 } from "./models";
import type { Graph, Workflow } from "./types";

export type Krea2ImageArgs = { prompt: string; width: number; height: number; seed: number; outputPrefix: string; steps?: number; unet?: string; lora?: string; loraStrength?: number };

/**
 * Krea 2 Turbo text-to-image, mirroring new-workflows/image_krea2_turbo_t2i_simple.json:
 * SageAttention 3 patch → realism LoRA → 12-step exp_heun_2_x0_sde, CFG 1, zeroed negative.
 * The export's VAEUtils 2× decoder is not installed on video-pc, so it decodes with the standard
 * Krea2 VAE at the requested size (same ≤ 2.4 MP canvas as Qwen).
 */
export function buildKrea2Image(a: Krea2ImageArgs): Graph {
  if (!a.prompt.trim()) throw new Error("请填写提示词");
  if (![a.width, a.height].every((n) => Number.isInteger(n) && n >= 256 && n % 32 === 0) || a.width * a.height > 2_400_000)
    throw new Error("图片宽高须为不小于 256 的 32 倍数，且不超过 2.4 MP");
  const wf: Workflow = {
    unet: { class_type: "UNETLoader", inputs: { unet_name: a.unet ?? KREA2.unet, weight_dtype: "default" } },
    sage: { class_type: "PathchSageAttentionKJ", inputs: { model: ["unet", 0], sage_attention: "sageattn3", allow_compile: false } },
    lora: { class_type: "LoraLoaderModelOnly", inputs: { model: ["sage", 0], lora_name: a.lora ?? KREA2.lora, strength_model: a.loraStrength ?? 1 } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: KREA2.clip, type: "krea2", device: "default" } },
    positive: { class_type: "CLIPTextEncode", inputs: { text: a.prompt, clip: ["clip", 0] } },
    negative: { class_type: "ConditioningZeroOut", inputs: { conditioning: ["positive", 0] } },
    latent: { class_type: "EmptyLatentImage", inputs: { width: a.width, height: a.height, batch_size: 1 } },
    sample: { class_type: "KSampler", inputs: { model: ["lora", 0], positive: ["positive", 0], negative: ["negative", 0], latent_image: ["latent", 0], seed: a.seed, steps: a.steps ?? 12, cfg: 1, sampler_name: "exp_heun_2_x0_sde", scheduler: "simple", denoise: 1 } },
    vae: { class_type: "VAELoader", inputs: { vae_name: KREA2.vae } },
    decode: { class_type: "VAEDecode", inputs: { samples: ["sample", 0], vae: ["vae", 0] } },
    save: { class_type: "SaveImage", inputs: { images: ["decode", 0], filename_prefix: a.outputPrefix } },
  };
  return { workflow: wf, samplerNode: "sample" };
}
