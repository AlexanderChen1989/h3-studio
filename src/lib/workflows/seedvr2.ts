import type { Graph, Link, Workflow } from "./types";
import { addFrameGeneration } from "./vfi";

export type SeedVR2Args = {
  scale: number; seed: number; sampler: string; scheduler: string; denoise: number; color: string;
  split: boolean; overlap: number; unet: string; vae: string;
};

/**
 * Tiling of SeedVR2's VAE encode / decode, where most of its time goes (the one sampling step is ~10 s). Video: 1024 px
 * tiles with 64 px overlap, 128 frames with 8 overlap; on video-pc (5 s 720P at ×2, i.e. 2560×1440, 3B, 2026-10-22) 170 s against
 * 301 s with the workflows' 512 / 128 / 64 / 8, at the same sharpness. Images keep the workflow's tiling (not measured),
 * whole in time.
 */
const SV_TILES = { tile_size: 1024, overlap: 64, temporal_size: 128, temporal_overlap: 8 };
const SV_IMAGE_TILES = { tile_size: 512, overlap: 128, temporal_size: 4096, temporal_overlap: 8 };

/**
 * The subgraph of video-pc's utility_seedvr2_3b_int8_upscale_video, flattened (its video slice and Split Latent
 * switches become plain wiring). Resize by the multiplier → SeedVR2 preprocess → tiled encode →
 * (temporal chunks) → one-step KSampler on SeedVR2 conditioning → (merge) → tiled decode → colour match to the resize.
 */
function addSeedVR2(wf: Workflow, sv: SeedVR2Args, images: Link, tiles = SV_TILES): Link {
  wf.svResize = { class_type: "ResizeImageMaskNode", inputs: { input: images, resize_type: "scale by multiplier", "resize_type.multiplier": sv.scale, scale_method: "lanczos" } };
  wf.svPre = { class_type: "SeedVR2Preprocess", inputs: { resized_images: ["svResize", 0] } };
  wf.svUnet = { class_type: "UNETLoader", inputs: { unet_name: sv.unet, weight_dtype: "default" } };
  wf.svVae = { class_type: "VAELoader", inputs: { vae_name: sv.vae } };
  wf.svEncode = { class_type: "VAEEncodeTiled", inputs: { pixels: ["svPre", 0], vae: ["svVae", 0], ...tiles } };
  let latent: Link = ["svEncode", 0];
  if (sv.split) {
    wf.svChunk = { class_type: "SeedVR2TemporalChunk", inputs: { latent, temporal_overlap: sv.overlap, chunking_mode: "auto" } };
    latent = ["svChunk", 0];
  }
  wf.svCond = { class_type: "SeedVR2Conditioning", inputs: { model: ["svUnet", 0], vae_conditioning: latent } };
  wf.svSample = {
    class_type: "KSampler",
    inputs: { model: ["svUnet", 0], positive: ["svCond", 0], negative: ["svCond", 1], latent_image: latent, seed: sv.seed, steps: 1, cfg: 1, sampler_name: sv.sampler, scheduler: sv.scheduler, denoise: sv.denoise },
  };
  let sampled: Link = ["svSample", 0];
  if (sv.split) {
    wf.svMerge = { class_type: "SeedVR2TemporalMerge", inputs: { latents: sampled, temporal_overlap: ["svChunk", 1] } };
    sampled = ["svMerge", 0];
  }
  wf.svDecode = { class_type: "VAEDecodeTiled", inputs: { samples: sampled, vae: ["svVae", 0], ...tiles } };
  wf.svPost = { class_type: "SeedVR2PostProcessing", inputs: { images: ["svDecode", 0], original_resized_images: ["svResize", 0], color_correction_method: sv.color } };
  return ["svPost", 0];
}

/** `interp`: frame generation after the crop, the video then at 2 × `fps` (the take's frame rate). */
export type PostGraphArgs = { video: string; sv: SeedVR2Args; width: number; height: number; outputPrefix: string; interp?: boolean; fps?: number };

/**
 * 后处理 · SeedVR2 (design v24): LoadVideo → SeedVR2 on its frames → crop to width×height (the source × multiplier on
 * the 8-pixel grid) → CreateVideo with the take's own sound, frame rate and bit depth → SaveVideo, like the workflow.
 */
export function buildPostGraph(a: PostGraphArgs): Graph {
  if (a.width % 8 || a.height % 8) throw new Error("放大后的尺寸须为 8 的倍数");
  const wf: Workflow = {
    src: { class_type: "LoadVideo", inputs: { file: a.video } },
    parts: { class_type: "GetVideoComponents", inputs: { video: ["src", 0] } },
  };
  const images = addSeedVR2(wf, a.sv, ["parts", 0]);
  wf.fit = { class_type: "ImageScale", inputs: { image: images, width: a.width, height: a.height, upscale_method: "bilinear", crop: "center" } };
  const out: Link = a.interp ? addFrameGeneration(wf, ["fit", 0]) : ["fit", 0];
  wf.video = { class_type: "CreateVideo", inputs: { images: out, audio: ["parts", 1], fps: a.interp ? (a.fps ?? 24) * 2 : ["parts", 2], bit_depth: ["parts", 3] } };
  wf.save = { class_type: "SaveVideo", inputs: { video: ["video", 0], filename_prefix: a.outputPrefix, format: "mp4", codec: "h264" } };
  return { workflow: wf, samplerNode: "svSample" };
}

export type ImageUpscaleArgs = { image: string; sv: SeedVR2Args; width: number; height: number; outputPrefix: string };

/**
 * 图片超分 (design v25), after video-pc's utility_seedvr2_3b_int8_upscale_image: LoadImage → its alpha joined back →
 * SeedVR2 → crop to width×height (the source × multiplier on the 8-pixel grid) → SaveImage.
 */
export function buildImageUpscaleGraph(a: ImageUpscaleArgs): Graph {
  if (a.width % 8 || a.height % 8) throw new Error("放大后的尺寸须为 8 的倍数");
  const wf: Workflow = {
    src: { class_type: "LoadImage", inputs: { image: a.image } },
    alpha: { class_type: "JoinImageWithAlpha", inputs: { image: ["src", 0], alpha: ["src", 1] } },
  };
  const images = addSeedVR2(wf, { ...a.sv, split: false }, ["alpha", 0], SV_IMAGE_TILES);
  wf.fit = { class_type: "ImageScale", inputs: { image: images, width: a.width, height: a.height, upscale_method: "lanczos", crop: "center" } };
  wf.save = { class_type: "SaveImage", inputs: { images: ["fit", 0], filename_prefix: a.outputPrefix } };
  return { workflow: wf, samplerNode: "svSample" };
}
