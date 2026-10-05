import { HEADSWAP, QWEN } from "./models";
import type { Graph, Workflow } from "./types";

export type HeadSwapArgs = { bodyImage: string; headImage: string; width: number; height: number; seed: number; outputPrefix: string; unet?: string };

/** Prompt from video-pc headswap.json (the bfs_head LoRA is trained on this wording). */
export const HEADSWAP_PROMPT =
  "head_swap: start with <image1> as the base image, keeping its lighting, environment, and background. remove the head from <image1> completely and replace it with the head from <image2>, strictly preserving the hair, eye color, nose structure from <image2>. copy the direction of the eye, head rotation, micro expressions from <image1>, high quality, sharp details, 4k";

/**
 * FaceSwap, mirroring video-pc headswap.json: Body is <image1> and Face is <image2> of a Qwen 2.1 edit
 * with the 8-step + bfs_head LoRAs, 8-step deis_2m, CFG 1. Body is center-cropped to the output canvas
 * and Face fitted inside it; references keep their own size (resolution 0). Preview/compare nodes are dropped.
 */
export function buildHeadSwap(a: HeadSwapArgs): Graph {
  if (![a.width, a.height].every((n) => Number.isInteger(n) && n >= 256 && n % 32 === 0) || a.width * a.height > 2_400_000)
    throw new Error("图片宽高须为不小于 256 的 32 倍数，且不超过 2.4 MP");
  const fit = (image: string, keep: "crop" | "resize") => ({
    class_type: "ImageResizeKJv2",
    inputs: { image: [image, 0], width: a.width, height: a.height, upscale_method: "lanczos", keep_proportion: keep, pad_color: "0, 0, 0", crop_position: "center", divisible_by: 32, device: "cpu" },
  });
  const wf: Workflow = {
    body: { class_type: "LoadImage", inputs: { image: a.bodyImage } },
    face: { class_type: "LoadImage", inputs: { image: a.headImage } },
    bodyFit: fit("body", "crop"),
    faceFit: fit("face", "resize"),
    model: { class_type: "UNETLoader", inputs: { unet_name: a.unet ?? HEADSWAP.unet, weight_dtype: "default" } },
    speedLora: { class_type: "LoraLoaderModelOnly", inputs: { model: ["model", 0], lora_name: HEADSWAP.speedLora, strength_model: 1 } },
    headLora: { class_type: "LoraLoaderModelOnly", inputs: { model: ["speedLora", 0], lora_name: HEADSWAP.headLora, strength_model: 1 } },
    cache: { class_type: "QwenImage21Cache", inputs: { model: ["headLora", 0], device: "auto", dtype: "default" } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: QWEN.clip, type: "qwen_image", device: "default" } },
    vae: { class_type: "VAELoader", inputs: { vae_name: QWEN.vae } },
    encode: {
      class_type: "TextEncodeQwenImage21",
      inputs: { clip: ["clip", 0], prompt: HEADSWAP_PROMPT, negative_prompt: "", resolution: 0, vae: ["vae", 0], "images.image_1": ["bodyFit", 0], "images.image_2": ["faceFit", 0] },
    },
    latent: { class_type: "EmptyLatentImage", inputs: { width: a.width, height: a.height, batch_size: 1 } },
    sample: { class_type: "KSampler", inputs: { model: ["cache", 0], positive: ["encode", 0], negative: ["encode", 1], latent_image: ["latent", 0], seed: a.seed, steps: 8, cfg: 1, sampler_name: "deis_2m", scheduler: "simple", denoise: 1 } },
    decode: { class_type: "VAEDecode", inputs: { samples: ["sample", 0], vae: ["vae", 0] } },
    save: { class_type: "SaveImage", inputs: { images: ["decode", 0], filename_prefix: a.outputPrefix } },
  };
  return { workflow: wf, samplerNode: "sample" };
}
