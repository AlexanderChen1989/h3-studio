import { QWEN } from "./models";
import type { Graph, Workflow } from "./types";

export type QwenImageArgs = { prompt: string; width: number; height: number; seed: number; outputPrefix: string; referenceImageNames?: string[]; steps?: number };

/** Alex Qwen 2.1 recipe: CFG 1, Euler/simple, 25 steps; refs through QwenImage21Cache. */
export function buildQwenImage(a: QwenImageArgs): Graph {
  if (![a.width, a.height].every((n) => Number.isInteger(n) && n >= 256 && n % 32 === 0) || a.width * a.height > 2_400_000)
    throw new Error("图片宽高须为不小于 256 的 32 倍数，且不超过 2.4 MP");
  const refs = a.referenceImageNames ?? [];
  if (refs.length > 3) throw new Error("最多使用 3 张参考图");
  const wf: Workflow = {
    model: { class_type: "UNETLoader", inputs: { unet_name: QWEN.unet, weight_dtype: "default" } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: QWEN.clip, type: "qwen_image", device: "default" } },
    vae: { class_type: "VAELoader", inputs: { vae_name: QWEN.vae } },
    encode: { class_type: "TextEncodeQwenImage21", inputs: { clip: ["clip", 0], prompt: a.prompt, negative_prompt: "", resolution: 1024, ...(refs.length ? { vae: ["vae", 0] } : {}) } },
    latent: { class_type: "EmptyLatentImage", inputs: { width: a.width, height: a.height, batch_size: 1 } },
    sample: { class_type: "KSampler", inputs: { model: [refs.length ? "cache" : "model", 0], positive: ["encode", 0], negative: ["encode", 1], latent_image: ["latent", 0], seed: a.seed, steps: a.steps ?? 25, cfg: 1, sampler_name: "euler", scheduler: "simple", denoise: 1 } },
    decode: { class_type: "VAEDecode", inputs: { samples: ["sample", 0], vae: ["vae", 0] } },
    save: { class_type: "SaveImage", inputs: { images: ["decode", 0], filename_prefix: a.outputPrefix } },
  };
  if (refs.length) wf.cache = { class_type: "QwenImage21Cache", inputs: { model: ["model", 0], device: "auto", dtype: "default" } };
  refs.forEach((image, i) => {
    wf[`ref${i + 1}`] = { class_type: "LoadImage", inputs: { image } };
    wf.encode.inputs[`images.image_${i + 1}`] = [`ref${i + 1}`, 0];
  });
  return { workflow: wf, samplerNode: "sample" };
}
