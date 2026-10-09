import { describe, expect, it } from "vitest";
import { buildSegmentGraph, type FastModel, type SeedVR2Args, type SegmentGraphArgs } from "./h3";
import { H3 } from "./models";

const base: SegmentGraphArgs = { mode: "text", model: "turbo", prompt: "雨夜城市航拍", width: 1344, height: 768, durationSec: 5, seed: 7, outputPrefix: "h3v/jb_1" };
const classes = (wf: Record<string, { class_type: string }>) => Object.values(wf).map((n) => n.class_type);

describe("buildSegmentGraph", () => {
  it("text × turbo: FL2VA + I2V turbo LoRA, 8 steps, 124 frames, audio muxed", () => {
    const { workflow: wf, samplerNode } = buildSegmentGraph(base);
    expect(samplerNode).toBe("sample");
    expect(wf.unet.inputs.unet_name).toBe(H3.fl2va);
    expect(wf.lora.inputs.lora_name).toBe(H3.i2vTurboLora);
    expect(wf.sigmas.inputs).toMatchObject({ steps: 8, scheduler: "simple", model: ["lora", 0] });
    expect(wf.condition.class_type).toBe("MiniMaxH3ImageToVideo");
    expect(wf.condition.inputs).toMatchObject({ width: 1344, height: 768, length: 124, prompt: "雨夜城市航拍" });
    expect(wf.video.inputs).toMatchObject({ images: ["decode", 0], audio: ["audio", 0], fps: 24 });
    expect(wf.save.inputs).toMatchObject({ filename_prefix: "h3v/jb_1", format: "mp4", codec: "h264" });
    expect(classes(wf)).not.toContain("PatchFlashAttentionKJ");
  });

  it("frames × standard: 20 steps, no LoRA, first/last fitted to canvas", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "frames", model: "standard", first: "h3v_jb_1_first.png", last: "h3v_jb_1_last.png" });
    expect(wf.lora).toBeUndefined();
    expect(wf.sigmas.inputs.steps).toBe(20);
    expect(wf.condition.inputs.first_frame).toEqual(["first_fit", 0]);
    expect(wf.condition.inputs.last_frame).toEqual(["last_fit", 0]);
    expect(wf.first_fit.inputs).toMatchObject({ image: ["first", 0], width: 1344, height: 768, crop: "center" });
  });

  it("ref × turbo: REF2VA + R2V LoRA, tag prefix, grouped reference inputs", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "ref", prompt: "<Picture 1> 走进 <Video 1>", refs: { images: ["a.png"], videos: ["b.mp4"], audios: ["c.wav"] } });
    expect(wf.unet.inputs.unet_name).toBe(H3.ref2va);
    expect(wf.lora.inputs.lora_name).toBe(H3.r2vTurboLora);
    expect(wf.condition.class_type).toBe("MiniMaxH3ReferenceToVideo");
    expect(String(wf.condition.inputs.prompt)).toMatch(/^使用 <Picture 1>、<Video 1>、<Audio 1> 作为引用素材/);
    expect(wf.condition.inputs["ref_images.ref_image_0"]).toEqual(["ri0", 0]);
    expect(wf.condition.inputs["ref_videos.ref_video_0"]).toEqual(["rv0_c", 0]);
    expect(wf.condition.inputs["ref_audios.ref_audio_0"]).toEqual(["ra0", 0]);
    expect(wf.condition.inputs.audio_vae).toEqual(["audioVae", 0]);
  });

  it("fast: fused KJ loader, sigma shift, 4 manual sigmas", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast" });
    expect(wf.model.class_type).toBe("DiffusionModelLoaderKJ");
    expect(wf.model.inputs.model_name).toBe(H3.fast);
    expect(wf.shift.inputs).toMatchObject({ shift_video: 12, shift_audio: 3 });
    expect(wf.sigmas.inputs.sigmas).toBe("0.9999166, 0.9728326, 0.9230769, 0.8, 0.0");
    expect(wf.guider.inputs.model).toEqual(["shift", 0]);
  });

  it("crops the 32-aligned generation back to the exact output size", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, width: 1280, height: 736, outputSize: { width: 1280, height: 720 } });
    expect(wf.condition.inputs).toMatchObject({ width: 1280, height: 736 });
    expect(wf.outFit.inputs).toMatchObject({ image: ["decode", 0], width: 1280, height: 720, crop: "center" });
    expect(wf.video.inputs.images).toEqual(["outFit", 0]);
    expect(classes(wf)).not.toContain("RTXVideoSuperResolution");
  });

  it("skips the crop when generation already matches the output size", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, outputSize: { width: 1344, height: 768 } });
    expect(wf.outFit).toBeUndefined();
    expect(wf.video.inputs.images).toEqual(["decode", 0]);
  });

  it("validates inputs", () => {
    expect(() => buildSegmentGraph({ ...base, prompt: " " })).toThrow("提示词");
    expect(() => buildSegmentGraph({ ...base, mode: "frames" })).toThrow("首帧");
    expect(() => buildSegmentGraph({ ...base, mode: "ref", refs: { images: [], videos: [], audios: [] } })).toThrow("至少");
    expect(() => buildSegmentGraph({ ...base, mode: "ref", refs: { images: ["1", "2", "3", "4", "5", "6", "7"], videos: [], audios: [] } })).toThrow("6");
    expect(() => buildSegmentGraph({ ...base, durationSec: 16 })).toThrow("5–15");
    expect(() => buildSegmentGraph({ ...base, width: 1280, height: 720 })).toThrow("32");
    expect(buildSegmentGraph({ ...base, mode: "ref", prompt: "", refs: { images: ["a.png"], videos: [], audios: [] } }).samplerNode).toBe("sample");
  });
});

describe("buildSegmentGraph — weights variant", () => {
  it("uses the W6A8 FL2VA/REF2VA weights when asked; Fast keeps its fused model", () => {
    expect(buildSegmentGraph({ ...base, weights: "w6a8" }).workflow.unet.inputs.unet_name).toBe(H3.fl2vaW6a8);
    expect(buildSegmentGraph({ ...base, mode: "ref", weights: "w6a8", refs: { images: ["a.png"], videos: [], audios: [] } }).workflow.unet.inputs.unet_name).toBe(H3.ref2vaW6a8);
    expect(buildSegmentGraph({ ...base, model: "fast", weights: "w6a8" }).workflow.model.inputs.model_name).toBe(H3.fast);
  });
});

describe("buildSegmentGraph — Fast · ErosMax beta4", () => {
  const eros = { unet: H3.erosMax, attention: "pytorch attention" as const };
  it("swaps the fused model for ErosMax behind ModelAttentionBackend, sampled like MiniMax_Extender (4 steps euler/simple)", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast", fastModel: eros });
    expect(H3.erosMax).toBe("minimaxh3/h3ErosMax_beta4.safetensors");
    expect(wf.model).toMatchObject({ class_type: "UNETLoader", inputs: { unet_name: H3.erosMax, weight_dtype: "default" } });
    expect(wf.attention).toMatchObject({ class_type: "ModelAttentionBackend", inputs: { model: ["model", 0], attention: "pytorch attention" } });
    expect(wf.guider.inputs).toMatchObject({ model: ["attention", 0], conditioning: ["condition", 0] });
    expect(wf.sigmas).toMatchObject({ class_type: "BasicScheduler", inputs: { model: ["attention", 0], scheduler: "simple", steps: 4, denoise: 1 } });
    expect(wf.sampler.inputs.sampler_name).toBe("euler");
    expect(classes(wf)).not.toContain("DiffusionModelLoaderKJ");
    expect(classes(wf)).not.toContain("ManualSigmas");
  });
  it("serves all three segment modes with the same base model", () => {
    const refs = { images: ["a.png"], videos: [], audios: [] };
    for (const g of [
      buildSegmentGraph({ ...base, model: "fast", fastModel: eros }),
      buildSegmentGraph({ ...base, mode: "frames", first: "f.png", model: "fast", fastModel: eros }),
      buildSegmentGraph({ ...base, mode: "ref", refs, model: "fast", fastModel: eros }),
    ]) expect(g.workflow.model.inputs.unet_name).toBe(H3.erosMax);
    expect(buildSegmentGraph({ ...base, mode: "ref", refs, model: "fast", fastModel: eros }).workflow.condition.class_type).toBe("MiniMaxH3ReferenceToVideo");
  });
  it("keeps the fused recipe when no Fast model is given or the fused one is chosen", () => {
    expect(buildSegmentGraph({ ...base, model: "fast" }).workflow.model.inputs.model_name).toBe(H3.fast);
    expect(buildSegmentGraph({ ...base, model: "fast", fastModel: { unet: H3.fast } }).workflow.shift).toBeDefined();
    expect(buildSegmentGraph({ ...base, fastModel: eros }).workflow.unet.inputs.unet_name).toBe(H3.fl2va);
  });
});

describe("buildSegmentGraph — Fast · ErosMax beta6 (h3director.json)", () => {
  const e6: FastModel = { unet: H3.erosMax6, attention: "comfy kitchen attention", sparse: { keepPercent: 10, start: 0.2, end: 1 }, steps: 8, sampler: "lcm", shift: { video: 12, audio: 3 } };
  it("loads like the Director: UNET → VSA sparse attention → comfy kitchen attention → sigma shift 12/3, then 8 steps lcm / simple", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast", fastModel: e6 });
    expect(H3.erosMax6).toBe("minimaxh3/h3ErosMax_beta6.safetensors");
    expect(wf.model).toEqual({ class_type: "UNETLoader", inputs: { unet_name: H3.erosMax6, weight_dtype: "default" } });
    expect(wf.sparse).toEqual({
      class_type: "BlockSparseAttention",
      inputs: { model: ["model", 0], selection: "vsa", "selection.keep_percent": 10, start_percent: 0.2, end_percent: 1, dense_blocks: "", min_tokens: 12288, extra_tokens: 256, sink_conditioning: "exact_kv_and_rows", verbose: false },
    });
    expect(wf.attention).toEqual({ class_type: "ModelAttentionBackend", inputs: { model: ["sparse", 0], attention: "comfy kitchen attention" } });
    expect(wf.shift).toEqual({ class_type: "MiniMaxH3SigmaShift", inputs: { model: ["attention", 0], shift_video: 12, shift_audio: 3 } });
    expect(wf.guider.inputs).toMatchObject({ model: ["shift", 0], conditioning: ["condition", 0] });
    expect(wf.sampler.inputs.sampler_name).toBe("lcm");
    expect(wf.sigmas).toEqual({ class_type: "BasicScheduler", inputs: { model: ["shift", 0], scheduler: "simple", steps: 8, denoise: 1 } });
  });
  it("the live preview wraps the shifted model; the face pass refines in the model's 8 steps", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast", fastModel: e6, preview: true, faceFix: true });
    expect(wf.preview.inputs.model).toEqual(["shift", 0]);
    expect(wf.guider.inputs.model).toEqual(["preview", 0]);
    expect(wf.sigmas.inputs.model).toEqual(["preview", 0]);
    expect(wf.faceFix.inputs).toMatchObject({ model: ["shift", 0], steps: 8 });
  });
});

describe("buildSegmentGraph — reference image size", () => {
  it("sends refs at full size (ref_image_size max, ≤ 2048 short edge) for every model tier", () => {
    const refs = { images: ["a.png"], videos: [], audios: [] };
    for (const g of [
      buildSegmentGraph({ ...base, mode: "ref", refs, model: "standard" }),
      buildSegmentGraph({ ...base, mode: "ref", refs, model: "turbo" }),
      buildSegmentGraph({ ...base, mode: "ref", refs, model: "fast" }),
      buildSegmentGraph({ ...base, mode: "ref", refs, model: "fast", fastModel: { unet: H3.erosMax, attention: "pytorch attention" } }),
    ]) expect(g.workflow.condition.inputs.ref_image_size).toBe("max");
  });
});

describe("buildSegmentGraph — Motion · 运动连贯", () => {
  const motion = { video: "h3v_jb_9_prev.mp4", ctx: 22, actx: 22 };
  it("pins the previous segment's tail (frames + audio) at the head and trims it off picture and sound", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, motion });
    expect(wf.prev).toMatchObject({ class_type: "LoadVideo", inputs: { file: "h3v_jb_9_prev.mp4" } });
    expect(wf.prevParts).toMatchObject({ class_type: "GetVideoComponents", inputs: { video: ["prev", 0] } });
    expect(wf.motion).toMatchObject({
      class_type: "MiniMaxH3MotionContext",
      inputs: {
        conditioning: ["condition", 0], vae: ["vae", 0], latent: ["condition", 1], context_frames: ["prevParts", 0],
        context_length: 22, encode_mode: "video", anchor_mode: "head", crop: "center",
        audio_context_length: 22, audio_mode: "timeline", target_start: 0, audio_vae: ["audioVae", 0], context_audio: ["prevParts", 1],
      },
    });
    expect(wf.guider.inputs.conditioning).toEqual(["motion", 0]);
    expect(wf.trim).toMatchObject({ class_type: "MiniMaxH3MotionContextTrim", inputs: { images: ["decode", 0], trim_frames: ["motion", 1], audio: ["audio", 0], fps: 24, match_tail: true } });
    expect(wf.video.inputs).toMatchObject({ images: ["trim", 0], audio: ["trim", 1] });
  });
  it("首尾帧: shifts the first-frame guide past the pinned context, last frame stays on the final frame", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "frames", first: "f.png", last: "l.png", motion });
    expect(wf.shiftGuides).toMatchObject({ class_type: "VideoPipelineShiftH3Guides", inputs: { positive: ["condition", 0], first_frame_index: 22, last_frame_index: 123 } });
    expect(wf.motion.inputs.conditioning).toEqual(["shiftGuides", 0]);
  });
  it("works for references and every model tier, and the crop still runs after the trim", () => {
    const refs = { images: ["a.png"], videos: [], audios: [] };
    for (const g of [
      buildSegmentGraph({ ...base, mode: "ref", refs, motion, model: "standard" }),
      buildSegmentGraph({ ...base, mode: "ref", refs, motion, model: "fast" }),
      buildSegmentGraph({ ...base, motion, model: "fast", fastModel: { unet: H3.erosMax, attention: "pytorch attention" } }),
    ]) expect(g.workflow.guider.inputs.conditioning).toEqual(["motion", 0]);
    const { workflow: wf } = buildSegmentGraph({ ...base, width: 1280, height: 736, outputSize: { width: 1280, height: 720 }, motion });
    expect(wf.outFit.inputs.image).toEqual(["trim", 0]);
    expect(wf.video.inputs).toMatchObject({ images: ["outFit", 0], audio: ["trim", 1] });
  });
  it("without a previous take there is no context and nothing to trim", () => {
    const { workflow: wf } = buildSegmentGraph(base);
    expect(wf.motion).toBeUndefined();
    expect(wf.trim).toBeUndefined();
    expect(wf.guider.inputs.conditioning).toEqual(["condition", 0]);
  });
});

describe("buildSegmentGraph — Refine · 精修放大", () => {
  const refine = { width: 1920, height: 1088, steps: 4, denoise: 0.3 };
  const at720 = { ...base, width: 1280, height: 736, outputSize: { width: 1920, height: 1080 }, refine };
  it("upscales the video latent with the learned H3 upscaler and re-samples it at low denoise", () => {
    const { workflow: wf, samplerNode } = buildSegmentGraph(at720);
    expect(samplerNode).toBe("sample,refineSample");
    expect(wf.upParams).toMatchObject({ class_type: "MMH3LatentUpscaleWithModelParams", inputs: { model_name: H3.latentUpscaler, width: 1920, height: 1088, device: "cuda", precision: "bf16" } });
    expect(wf.refineCond).toMatchObject({ class_type: "MiniMaxH3ImageToVideo", inputs: { prompt: "雨夜城市航拍", width: 1920, height: 1088, length: 124 } });
    expect(wf.refineSigmas).toMatchObject({ class_type: "BasicScheduler", inputs: { model: ["lora", 0], scheduler: "simple", steps: 4, denoise: 0.3 } });
    expect(wf.refineSample).toEqual({
      class_type: "MMH3UltimateUpscale",
      inputs: { model: ["lora", 0], conditioning: ["refineCond", 0], latent: ["sample", 0], noise: ["noise", 0], sampler: ["sampler", 0], sigmas: ["refineSigmas", 0], cfg: 1, latent_upscale_param: ["upParams", 0] },
    });
    expect(wf.decode.inputs.samples).toEqual(["refineSample", 0]);
    expect(wf.audio.inputs.samples).toEqual(["sample", 0]);
    expect(wf.outFit.inputs).toMatchObject({ image: ["decode", 0], width: 1920, height: 1080, crop: "center" });
  });
  it("re-conditions references and keyframes at the refine size", () => {
    const refs = { images: ["a.png"], videos: [], audios: [] };
    const r = buildSegmentGraph({ ...at720, mode: "ref", refs }).workflow;
    expect(r.refineCond).toMatchObject({ class_type: "MiniMaxH3ReferenceToVideo", inputs: { width: 1920, height: 1088, ref_image_size: "max", "ref_images.ref_image_0": ["ri0", 0] } });
    const f = buildSegmentGraph({ ...at720, mode: "frames", first: "f.png" }).workflow;
    expect(f.first_rfit.inputs).toMatchObject({ image: ["first", 0], width: 1920, height: 1088, crop: "center" });
    expect(f.refineCond.inputs.first_frame).toEqual(["first_rfit", 0]);
  });
  it("uses each tier's own model for the second pass", () => {
    expect(buildSegmentGraph({ ...at720, model: "standard" }).workflow.refineSigmas.inputs.model).toEqual(["unet", 0]);
    expect(buildSegmentGraph({ ...at720, model: "fast" }).workflow.refineSigmas.inputs.model).toEqual(["shift", 0]);
    expect(buildSegmentGraph({ ...at720, model: "fast", fastModel: { unet: H3.erosMax, attention: "pytorch attention" } }).workflow.refineSample.inputs.model).toEqual(["attention", 0]);
  });
  it("with Motion: pins the context at the refine size too, trims refined picture with first-pass audio", () => {
    const { workflow: wf } = buildSegmentGraph({ ...at720, mode: "frames", first: "f.png", motion: { video: "p.mp4", ctx: 22, actx: 22 } });
    expect(wf.refineShiftGuides.inputs).toMatchObject({ positive: ["refineCond", 0], first_frame_index: 22 });
    expect(wf.refineMotion.inputs).toMatchObject({ conditioning: ["refineShiftGuides", 0], latent: ["refineCond", 1], context_frames: ["prevParts", 0] });
    expect(wf.refineSample.inputs.conditioning).toEqual(["refineMotion", 0]);
    expect(wf.trim.inputs).toMatchObject({ images: ["decode", 0], trim_frames: ["motion", 1], audio: ["audio", 0] });
    expect(wf.outFit.inputs.image).toEqual(["trim", 0]);
  });
  it("rejects a refine canvas H3 cannot patch", () => {
    expect(() => buildSegmentGraph({ ...at720, refine: { ...refine, height: 1080 } })).toThrow("32");
  });
});

describe("buildSegmentGraph — Refine · SeedVR2 (design v23, utility_seedvr2_3b_int8_upscale_video)", () => {
  const sv: SeedVR2Args = {
    scale: 2, seed: 959948902156062, sampler: "euler", scheduler: "simple", denoise: 1, color: "lab", split: true, overlap: 0,
    unet: "seedvr2/seedvr2_3b_int8_convrot.safetensors", vae: "seedvr2/seedvr2_ema_vae_fp16.safetensors",
  };
  const at720 = { ...base, width: 1280, height: 736, outputSize: { width: 2560, height: 1440 }, seedvr2: sv };
  const tiles = { tile_size: 512, overlap: 128, temporal_size: 64, temporal_overlap: 8 };
  it("upscales the decoded frames the way the workflow's subgraph does, then crops to the delivered size", () => {
    const { workflow: wf, samplerNode } = buildSegmentGraph(at720);
    expect(samplerNode).toBe("sample,svSample");
    expect(wf.refineSample).toBeUndefined();
    expect(wf.decode.inputs.samples).toEqual(["sample", 0]);
    expect(wf.svResize).toEqual({ class_type: "ResizeImageMaskNode", inputs: { input: ["decode", 0], resize_type: "scale by multiplier", "resize_type.multiplier": 2, scale_method: "lanczos" } });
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
    expect(wf.outFit.inputs).toMatchObject({ image: ["svPost", 0], width: 2560, height: 1440, crop: "center" });
    expect(wf.video.inputs.images).toEqual(["outFit", 0]);
  });
  it("without split_latent samples the whole latent in one go", () => {
    const { workflow: wf } = buildSegmentGraph({ ...at720, seedvr2: { ...sv, split: false, overlap: 4 } });
    expect(wf.svChunk).toBeUndefined();
    expect(wf.svMerge).toBeUndefined();
    expect(wf.svCond.inputs.vae_conditioning).toEqual(["svEncode", 0]);
    expect(wf.svSample.inputs.latent_image).toEqual(["svEncode", 0]);
    expect(wf.svDecode.inputs.samples).toEqual(["svSample", 0]);
  });
  it("runs after the Motion trim and the face pass, so it upscales exactly the delivered frames", () => {
    const { workflow: wf, samplerNode } = buildSegmentGraph({ ...at720, faceFix: true, motion: { video: "prev.mp4", ctx: 22, actx: 22 } });
    expect(samplerNode).toBe("sample,faceFix,svSample");
    expect(wf.faceFix.inputs.images).toEqual(["trim", 0]);
    expect(wf.svResize.inputs.input).toEqual(["faceFix", 0]);
  });
  it("is one Refine method or the other, never both", () => {
    expect(() => buildSegmentGraph({ ...at720, refine: { width: 1920, height: 1088, steps: 4, denoise: 0.3 } })).toThrow("Refine");
  });
});

describe("buildSegmentGraph — live preview", () => {
  it("patches the sampling model with KJ preview override (animated TAEH3 frames) for both passes", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, preview: true, refine: { width: 1920, height: 1088, steps: 4, denoise: 0.3 }, width: 1280, height: 736 });
    expect(wf.preview).toEqual({
      class_type: "ModelPreviewOverrideKJ",
      inputs: { model: ["lora", 0], max_resolution: 512, jpeg_quality: 80, suppress_default_preview: true, preview_frames: 16, preview_fps: 12, tiny_vae: "taeh3.safetensors" },
    });
    expect(wf.guider.inputs.model).toEqual(["preview", 0]);
    expect(wf.sigmas.inputs.model).toEqual(["preview", 0]);
    expect(wf.refineSample.inputs.model).toEqual(["preview", 0]);
    const fast = buildSegmentGraph({ ...base, model: "fast", preview: true }).workflow;
    expect(fast.preview.inputs.model).toEqual(["shift", 0]);
    expect(fast.guider.inputs.model).toEqual(["preview", 0]);
    expect(buildSegmentGraph(base).workflow.preview).toBeUndefined();
  });
});

describe("buildSegmentGraph — 人脸修复", () => {
  it("runs the Director face refine on the delivered frames with the base model, before the crop", () => {
    const g = buildSegmentGraph({ ...base, width: 1280, height: 736, outputSize: { width: 1280, height: 720 }, preview: true, faceFix: true });
    const wf = g.workflow;
    expect(g.samplerNode).toBe("sample,faceFix");
    expect(wf.faceFix).toMatchObject({
      class_type: "H3VFaceRefine",
      inputs: {
        images: ["decode", 0], model: ["lora", 0], clip: ["clip", 0], vae: ["vae", 0], audio_vae: ["audioVae", 0], prompt: "雨夜城市航拍", seed: 7,
        detector: "face_yolov8m.pt", denoise: 0.4, steps: 8, canvas_mode: "auto_capped_768", paste_region: "face_only", fade_head: 0,
      },
    });
    expect(wf.outFit.inputs.image).toEqual(["faceFix", 0]);
  });
  it("Fast tier (fused or ErosMax, both 4-step distilled) refines the face in 4 steps; Standard keeps 8", () => {
    const steps = (a: Partial<SegmentGraphArgs>) => buildSegmentGraph({ ...base, ...a, faceFix: true }).workflow.faceFix.inputs.steps;
    expect(steps({ model: "fast" })).toBe(4);
    expect(steps({ model: "fast", fastModel: { unet: H3.erosMax, attention: "pytorch attention" } })).toBe(4);
    expect(steps({ model: "standard" })).toBe(8);
  });
  it("with Motion: refines after the trim and fades the head back at the seam; refs feed the face pass", () => {
    const refs = { images: ["a.png", "b.png"], videos: [], audios: [] };
    const wf = buildSegmentGraph({ ...base, mode: "ref", refs, motion: { video: "p.mp4", ctx: 22, actx: 22 }, faceFix: true }).workflow;
    expect(wf.faceFix.inputs).toMatchObject({ images: ["trim", 0], fade_head: 12, ref_image_1: ["ri0", 0], ref_image_2: ["ri1", 0] });
    expect(wf.video.inputs.images).toEqual(["faceFix", 0]);
  });
});
