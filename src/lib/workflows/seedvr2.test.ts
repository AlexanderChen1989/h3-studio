import { describe, expect, it } from "vitest";
import { buildImageUpscaleGraph, buildPostGraph, type SeedVR2Args } from "./seedvr2";

const sv: SeedVR2Args = {
  scale: 2, seed: 959948902156062, sampler: "euler", scheduler: "simple", denoise: 1, color: "lab", split: true, overlap: 0,
  unet: "seedvr2/seedvr2_3b_int8_convrot.safetensors", vae: "seedvr2/seedvr2_ema_vae_fp16.safetensors",
};
const args = { video: "h3v_jb_1_src.mp4", sv, width: 2560, height: 1440, outputPrefix: "h3v/jb_1" };
// Video VAE tiling: 1024 px tiles with 64 px overlap, 128 frames with 8 overlap. On video-pc (5 s 720P at ×2 = 2560×1440, 3B,
// 2026-10-22) that took 170 s against 301 s with the workflow's 512 / 128 / 64 / 8, at the same sharpness.
const tiles = { tile_size: 1024, overlap: 64, temporal_size: 128, temporal_overlap: 8 };

describe("buildPostGraph — 后处理 · SeedVR2 (design v24, utility_seedvr2_3b_int8_upscale_video)", () => {
  it("loads the take, upscales its frames like the workflow's subgraph, and saves them with the take's own sound and frame rate", () => {
    const { workflow: wf, samplerNode } = buildPostGraph(args);
    expect(samplerNode).toBe("svSample");
    expect(wf.src).toEqual({ class_type: "LoadVideo", inputs: { file: "h3v_jb_1_src.mp4" } });
    expect(wf.parts).toEqual({ class_type: "GetVideoComponents", inputs: { video: ["src", 0] } });
    expect(wf.svResize).toEqual({ class_type: "ResizeImageMaskNode", inputs: { input: ["parts", 0], resize_type: "scale by multiplier", "resize_type.multiplier": 2, scale_method: "lanczos" } });
    expect(wf.svPre).toEqual({ class_type: "SeedVR2Preprocess", inputs: { resized_images: ["svResize", 0] } });
    expect(wf.svUnet).toEqual({ class_type: "UNETLoader", inputs: { unet_name: sv.unet, weight_dtype: "default" } });
    expect(wf.svVae).toEqual({ class_type: "VAELoader", inputs: { vae_name: sv.vae } });
    expect(wf.svEncode).toEqual({ class_type: "VAEEncodeTiled", inputs: { pixels: ["svPre", 0], vae: ["svVae", 0], ...tiles } });
    expect(wf.svChunk).toEqual({ class_type: "SeedVR2TemporalChunk", inputs: { latent: ["svEncode", 0], temporal_overlap: 0, chunking_mode: "auto" } });
    expect(wf.svCond).toEqual({ class_type: "SeedVR2Conditioning", inputs: { model: ["svUnet", 0], vae_conditioning: ["svChunk", 0] } });
    expect(wf.svSample).toEqual({
      class_type: "KSampler",
      inputs: { model: ["svUnet", 0], positive: ["svCond", 0], negative: ["svCond", 1], latent_image: ["svChunk", 0], seed: sv.seed, steps: 1, cfg: 1, sampler_name: "euler", scheduler: "simple", denoise: 1 },
    });
    expect(wf.svMerge).toEqual({ class_type: "SeedVR2TemporalMerge", inputs: { latents: ["svSample", 0], temporal_overlap: ["svChunk", 1] } });
    expect(wf.svDecode).toEqual({ class_type: "VAEDecodeTiled", inputs: { samples: ["svMerge", 0], vae: ["svVae", 0], ...tiles } });
    expect(wf.svPost).toEqual({ class_type: "SeedVR2PostProcessing", inputs: { images: ["svDecode", 0], original_resized_images: ["svResize", 0], color_correction_method: "lab" } });
    expect(wf.fit).toEqual({ class_type: "ImageScale", inputs: { image: ["svPost", 0], width: 2560, height: 1440, upscale_method: "bilinear", crop: "center" } });
    expect(wf.video).toEqual({ class_type: "CreateVideo", inputs: { images: ["fit", 0], audio: ["parts", 1], fps: ["parts", 2], bit_depth: ["parts", 3] } });
    expect(wf.save).toEqual({ class_type: "SaveVideo", inputs: { video: ["video", 0], filename_prefix: "h3v/jb_1", format: "mp4", codec: "h264" } });
  });
  it("without split_latent samples the whole latent in one go", () => {
    const { workflow: wf } = buildPostGraph({ ...args, sv: { ...sv, split: false, overlap: 4 } });
    expect(wf.svChunk).toBeUndefined();
    expect(wf.svMerge).toBeUndefined();
    expect(wf.svCond.inputs.vae_conditioning).toEqual(["svEncode", 0]);
    expect(wf.svSample.inputs.latent_image).toEqual(["svEncode", 0]);
    expect(wf.svDecode.inputs.samples).toEqual(["svSample", 0]);
  });
  it("delivers on the 8-pixel grid (h264 needs even sizes)", () => {
    expect(() => buildPostGraph({ ...args, width: 1071 })).toThrow("8");
  });
});

describe("buildImageUpscaleGraph — 图片超分 (design v25, utility_seedvr2_3b_int8_upscale_image)", () => {
  const img = { image: "h3v_jb_2_src.png", sv: { ...sv, split: false, scale: 4, color: "lab" }, width: 4096, height: 2304, outputPrefix: "h3v/jb_2" };
  it("loads the image with its alpha, runs the workflow's SeedVR2 chain (single-frame tiling), fits the 8-pixel grid and saves a PNG", () => {
    const { workflow: wf, samplerNode } = buildImageUpscaleGraph(img);
    const imageTiles = { tile_size: 512, overlap: 128, temporal_size: 4096, temporal_overlap: 8 };
    expect(samplerNode).toBe("svSample");
    expect(wf.src).toEqual({ class_type: "LoadImage", inputs: { image: "h3v_jb_2_src.png" } });
    expect(wf.alpha).toEqual({ class_type: "JoinImageWithAlpha", inputs: { image: ["src", 0], alpha: ["src", 1] } });
    expect(wf.svResize.inputs).toMatchObject({ input: ["alpha", 0], "resize_type.multiplier": 4 });
    expect(wf.svEncode.inputs).toEqual({ pixels: ["svPre", 0], vae: ["svVae", 0], ...imageTiles });
    expect(wf.svDecode.inputs).toEqual({ samples: ["svSample", 0], vae: ["svVae", 0], ...imageTiles });
    expect(wf.svChunk).toBeUndefined();
    expect(wf.fit).toEqual({ class_type: "ImageScale", inputs: { image: ["svPost", 0], width: 4096, height: 2304, upscale_method: "lanczos", crop: "center" } });
    expect(wf.save).toEqual({ class_type: "SaveImage", inputs: { images: ["fit", 0], filename_prefix: "h3v/jb_2" } });
  });
  it("never splits a single image into temporal chunks", () => {
    expect(buildImageUpscaleGraph({ ...img, sv: { ...img.sv, split: true } }).workflow.svChunk).toBeUndefined();
  });
});
