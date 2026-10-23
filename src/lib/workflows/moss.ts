import { MOSS } from "./models";
import type { Graph, Link, Workflow } from "./types";

export type MossImageArgs = {
  prompt: string; width: number; height: number; seed: number; outputPrefix: string;
  steps?: number; cfg?: number; lora?: string; clip?: string;
};

/**
 * MOSS-Image SFT text-to-image as OpenMOSS recommends (github.com/OpenMOSS/MOSS-Image): flow-matching Euler, 50 steps,
 * CFG 3, shift 5 (the model's own default in ComfyUI), the negative branch skipping layer 22
 * (SkipLayerGuidanceDiTSimple), on a Flux2 latent; the negative prompt is video-pc's moss-image.json one. A few-step
 * LoRA (the community DMD2 8-step one) is patched on before the skip and runs at CFG 1, where the negative pass and
 * the skip drop out. On video-pc's RTX 5090, 2 MP: about 29 s at 50 steps, 3 s with DMD2 (2026-10-24).
 */
export function buildMossImage(a: MossImageArgs): Graph {
  if (!a.prompt.trim()) throw new Error("请填写提示词");
  if (![a.width, a.height].every((n) => Number.isInteger(n) && n % 16 === 0)) throw new Error("MOSS Image 的宽高须为 16 的倍数");
  const px = a.width * a.height;
  if (px < 250_000) throw new Error("MOSS Image 的画面不能小于 0.25 MP");
  if (px > 4_200_000) throw new Error("MOSS Image 的画面不能超过 4 MP");
  const wf: Workflow = { unet: { class_type: "UNETLoader", inputs: { unet_name: MOSS.unet, weight_dtype: "default" } } };
  let model: Link = ["unet", 0];
  if (a.lora) {
    wf.lora = { class_type: "LoraLoaderModelOnly", inputs: { model, lora_name: a.lora, strength_model: 1 } };
    model = ["lora", 0];
  }
  Object.assign(wf, {
    slg: { class_type: "SkipLayerGuidanceDiTSimple", inputs: { model, double_layers: "", single_layers: "22", start_percent: 0, end_percent: 1 } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: a.clip ?? MOSS.clip, type: "moss_image", device: "default" } },
    positive: { class_type: "CLIPTextEncode", inputs: { text: a.prompt, clip: ["clip", 0] } },
    negative: { class_type: "CLIPTextEncode", inputs: { text: MOSS.negative, clip: ["clip", 0] } },
    latent: { class_type: "EmptyFlux2LatentImage", inputs: { width: a.width, height: a.height, batch_size: 1 } },
    sample: {
      class_type: "KSampler",
      inputs: { model: ["slg", 0], positive: ["positive", 0], negative: ["negative", 0], latent_image: ["latent", 0], seed: a.seed, steps: a.steps ?? 50, cfg: a.cfg ?? 3, sampler_name: "euler", scheduler: "simple", denoise: 1 },
    },
    vae: { class_type: "VAELoader", inputs: { vae_name: MOSS.vae } },
    decode: { class_type: "VAEDecode", inputs: { samples: ["sample", 0], vae: ["vae", 0] } },
    save: { class_type: "SaveImage", inputs: { images: ["decode", 0], filename_prefix: a.outputPrefix } },
  } satisfies Workflow);
  return { workflow: wf, samplerNode: "sample" };
}
