import { describe, expect, it } from "vitest";
import { RECIPES } from "../recipes";
import { buildSegmentGraph, type FastModel, type SegmentGraphArgs } from "./h3";
import { H3 } from "./models";

const base: SegmentGraphArgs = { mode: "text", model: "standard", prompt: "雨夜城市航拍", width: 1344, height: 768, durationSec: 5, seed: 7, outputPrefix: "h3v/jb_1" };
const classes = (wf: Record<string, { class_type: string }>) => Object.values(wf).map((n) => n.class_type);
const omni = RECIPES.vid_fast_ref.find((r) => r.id === "fast-omni") as FastModel;
const v2 = RECIPES.vid_fast.find((r) => r.id === "fast-v2") as FastModel;
const e6 = RECIPES.vid_fast.find((r) => r.id === "fast-erosmax6") as FastModel;
const sparseIn = { dense_blocks: "", min_tokens: 12288, extra_tokens: 256, sink_conditioning: "exact_kv_and_rows", verbose: false };

describe("buildSegmentGraph", () => {
  it("text × standard: FL2VA, no LoRA, 20 steps res_multistep, 124 frames, audio muxed", () => {
    const { workflow: wf, samplerNode } = buildSegmentGraph(base);
    expect(samplerNode).toBe("sample");
    expect(wf.unet.inputs.unet_name).toBe(H3.fl2va);
    expect(wf.lora).toBeUndefined();
    expect(wf.sampler.inputs.sampler_name).toBe("res_multistep");
    expect(wf.sigmas.inputs).toMatchObject({ steps: 20, scheduler: "simple", model: ["unet", 0] });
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

  it("ref × standard: REF2VA, tag prefix, grouped reference inputs", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "ref", prompt: "<Picture 1> 走进 <Video 1>", refs: { images: ["a.png"], videos: ["b.mp4"], audios: ["c.wav"] } });
    expect(wf.unet.inputs.unet_name).toBe(H3.ref2va);
    expect(wf.lora).toBeUndefined();
    expect(wf.condition.class_type).toBe("MiniMaxH3ReferenceToVideo");
    expect(String(wf.condition.inputs.prompt)).toMatch(/^使用 <Picture 1>、<Video 1>、<Audio 1> 作为引用素材/);
    expect(wf.condition.inputs["ref_images.ref_image_0"]).toEqual(["ri0", 0]);
    expect(wf.condition.inputs["ref_videos.ref_video_0"]).toEqual(["rv0_c", 0]);
    expect(wf.condition.inputs["ref_audios.ref_audio_0"]).toEqual(["ra0", 0]);
    expect(wf.condition.inputs.audio_vae).toEqual(["audioVae", 0]);
  });

  it("fast needs its recipe's model or LoRA (there is no built-in Fast model since the fused one went, 2026-10-27)", () => {
    expect(() => buildSegmentGraph({ ...base, model: "fast" })).toThrow("Fast 工作流");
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
    // MiniMax H3 takes up to 9 references (ref_images max 9), at most 3 videos and 3 audios (design v28)
    const nine = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
    expect(buildSegmentGraph({ ...base, mode: "ref", refs: { images: nine, videos: [], audios: [] } }).workflow.condition.inputs["ref_images.ref_image_8"]).toEqual(["ri8", 0]);
    expect(() => buildSegmentGraph({ ...base, mode: "ref", refs: { images: [...nine, "10"], videos: [], audios: [] } })).toThrow("MiniMax H3 最多 9 个引用");
    expect(() => buildSegmentGraph({ ...base, mode: "ref", refs: { images: nine.slice(0, 7), videos: ["v"], audios: ["a", "b"] } })).toThrow("MiniMax H3 最多 9 个引用");
    expect(() => buildSegmentGraph({ ...base, durationSec: 16 })).toThrow("2–15");
    expect(() => buildSegmentGraph({ ...base, durationSec: 1 })).toThrow("2–15");
    // Short clips down to 2 s: 48 frames at 24 fps, sampled as 56 (17k+5).
    expect(buildSegmentGraph({ ...base, durationSec: 2 }).workflow.condition.inputs.length).toBe(56);
    expect(() => buildSegmentGraph({ ...base, width: 1280, height: 720 })).toThrow("32");
    expect(buildSegmentGraph({ ...base, mode: "ref", prompt: "", refs: { images: ["a.png"], videos: [], audios: [] } }).samplerNode).toBe("sample");
  });
});

describe("buildSegmentGraph — weights variant", () => {
  it("uses the W6A8 FL2VA/REF2VA weights when asked; Fast keeps its recipe's model", () => {
    expect(buildSegmentGraph({ ...base, weights: "w6a8" }).workflow.unet.inputs.unet_name).toBe(H3.fl2vaW6a8);
    expect(buildSegmentGraph({ ...base, mode: "ref", weights: "w6a8", refs: { images: ["a.png"], videos: [], audios: [] } }).workflow.unet.inputs.unet_name).toBe(H3.ref2vaW6a8);
    expect(buildSegmentGraph({ ...base, model: "fast", weights: "w6a8", fastModel: omni }).workflow.model.inputs.unet_name).toBe(H3.omni);
  });
});

describe("buildSegmentGraph — Fast · FastH3 V2 (Comfy-Org's video_fastvideo_fasth3 t2v / i2v templates)", () => {
  it("loads as the templates do: UNET → sigma shift 10/3 → comfy kitchen attention → VSA 10 % from 20 %, then 8 steps res_multistep / simple", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast", fastModel: v2 });
    expect(wf.model).toEqual({ class_type: "UNETLoader", inputs: { unet_name: "minimaxh3/fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors", weight_dtype: "default" } });
    expect(wf.shift).toEqual({ class_type: "MiniMaxH3SigmaShift", inputs: { model: ["model", 0], shift_video: 10, shift_audio: 3 } });
    expect(wf.attention).toEqual({ class_type: "ModelAttentionBackend", inputs: { model: ["shift", 0], attention: "comfy kitchen attention" } });
    expect(wf.sparse).toEqual({ class_type: "BlockSparseAttention", inputs: { model: ["attention", 0], selection: "vsa", "selection.keep_percent": 10, start_percent: 0.2, end_percent: 1, ...sparseIn } });
    expect(wf.guider.inputs).toMatchObject({ model: ["sparse", 0], conditioning: ["condition", 0] });
    expect(wf.sampler.inputs.sampler_name).toBe("res_multistep");
    expect(wf.sigmas).toEqual({ class_type: "BasicScheduler", inputs: { model: ["sparse", 0], scheduler: "simple", steps: 8, denoise: 1 } });
    expect(wf.condition.class_type).toBe("MiniMaxH3ImageToVideo");
    expect(buildSegmentGraph({ ...base, mode: "frames", first: "f.png", model: "fast", fastModel: v2 }).workflow.condition.inputs.first_frame).toEqual(["first_fit", 0]);
  });
  it("标准 ignores a Fast recipe's model", () => {
    expect(buildSegmentGraph({ ...base, fastModel: v2 }).workflow.unet.inputs.unet_name).toBe(H3.fl2va);
  });
});

describe("buildSegmentGraph — Fast · ErosMax beta6 (h3director.json)", () => {
  it("loads in the official template order: UNET → sigma shift 10/3 → comfy kitchen attention → VSA sparse attention, then 10 steps lcm / simple", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast", fastModel: e6 });
    expect(H3.erosMax6).toBe("minimaxh3/h3ErosMax_beta6.safetensors");
    expect(wf.model).toEqual({ class_type: "UNETLoader", inputs: { unet_name: H3.erosMax6, weight_dtype: "default" } });
    // The sparse patch reads the sampling's shift when applied: after the shift node it starts at 20 % of the 10/3 schedule.
    expect(wf.shift).toEqual({ class_type: "MiniMaxH3SigmaShift", inputs: { model: ["model", 0], shift_video: 10, shift_audio: 3 } });
    expect(wf.attention).toEqual({ class_type: "ModelAttentionBackend", inputs: { model: ["shift", 0], attention: "comfy kitchen attention" } });
    expect(wf.sparse).toEqual({ class_type: "BlockSparseAttention", inputs: { model: ["attention", 0], selection: "vsa", "selection.keep_percent": 10, start_percent: 0.2, end_percent: 1, ...sparseIn } });
    expect(wf.guider.inputs).toMatchObject({ model: ["sparse", 0], conditioning: ["condition", 0] });
    expect(wf.sampler.inputs.sampler_name).toBe("lcm");
    expect(wf.sigmas).toEqual({ class_type: "BasicScheduler", inputs: { model: ["sparse", 0], scheduler: "simple", steps: 10, denoise: 1 } });
  });
  it("the live preview wraps the patched model; the face pass refines in the model's 10 steps", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast", fastModel: e6, preview: true, faceFix: true });
    expect(wf.preview.inputs.model).toEqual(["sparse", 0]);
    expect(wf.guider.inputs.model).toEqual(["preview", 0]);
    expect(wf.sigmas.inputs.model).toEqual(["preview", 0]);
    expect(wf.faceFix.inputs).toMatchObject({ model: ["sparse", 0], steps: 10 });
  });
});

describe("buildSegmentGraph — reference image size", () => {
  it("sends refs at full size (ref_image_size max, ≤ 2048 short edge) for every model tier", () => {
    const refs = { images: ["a.png"], videos: [], audios: [] };
    for (const g of [
      buildSegmentGraph({ ...base, mode: "ref", refs, model: "standard" }),
      buildSegmentGraph({ ...base, mode: "ref", refs, model: "fast", fastModel: omni }),
      buildSegmentGraph({ ...base, mode: "ref", refs, model: "fast", fastModel: e6 }),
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
    expect(wf.trim).toMatchObject({ class_type: "MiniMaxH3MotionContextTrim", inputs: { images: ["keep", 0], trim_frames: ["motion", 1], audio: ["keepAudio", 0], fps: 24, match_tail: true } });
    expect(wf.video.inputs).toMatchObject({ images: ["trim", 0], audio: ["trim", 1] });
  });
  it("delivers the segment's full length: samples it plus the pinned head (17k+5), keeps head + length, trims the head", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, motion }); // 5 s = 124 frames
    expect(wf.condition.inputs.length).toBe(158); // 124 + 22 = 146 → 158
    expect(wf.keep).toMatchObject({ class_type: "ImageFromBatch", inputs: { image: ["decode", 0], batch_index: 0, length: 146 } });
    // The trim node insists the sound already spans the frames it is given (±0.5%), so the sound is cut alike.
    expect(wf.keepAudio).toMatchObject({ class_type: "TrimAudioDuration", inputs: { audio: ["audio", 0], start_index: 0, duration: 146 / 24 } });
    const long = buildSegmentGraph({ ...base, durationSec: 15, motion: { ...motion, ctx: 39, actx: 22 } }).workflow; // 362 frames
    expect(long.condition.inputs.length).toBe(413); // 362 + 39 = 401 → 413
    expect(long.keep.inputs.length).toBe(401);
    expect(long.keepAudio.inputs.duration).toBe(401 / 24);
    expect(buildSegmentGraph({ ...base, durationSec: 15 }).workflow.condition.inputs.length).toBe(362);
  });
  it("首尾帧: the pinned context replaces the first frame; the last frame lands on the last delivered frame", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "frames", first: "f.png", last: "l.png", motion });
    expect(wf.condition.inputs.first_frame).toBeUndefined();
    expect(wf.first).toBeUndefined();
    expect(wf.condition.inputs.last_frame).toEqual(["last_fit", 0]);
    expect(wf.shiftGuides).toMatchObject({ class_type: "VideoPipelineShiftH3Guides", inputs: { positive: ["condition", 0], first_frame_index: 22, last_frame_index: 145 } });
    expect(wf.motion.inputs.conditioning).toEqual(["shiftGuides", 0]);
    const noLast = buildSegmentGraph({ ...base, mode: "frames", motion }).workflow;
    expect(noLast.shiftGuides).toBeUndefined();
    expect(noLast.motion.inputs.conditioning).toEqual(["condition", 0]);
    expect(() => buildSegmentGraph({ ...base, mode: "frames" })).toThrow("首尾帧模式需要首帧图片");
  });
  it("works for references and every model tier, and the crop still runs after the trim", () => {
    const refs = { images: ["a.png"], videos: [], audios: [] };
    for (const g of [
      buildSegmentGraph({ ...base, mode: "ref", refs, motion, model: "standard" }),
      buildSegmentGraph({ ...base, mode: "ref", refs, motion, model: "fast", fastModel: omni }),
      buildSegmentGraph({ ...base, motion, model: "fast", fastModel: omni }),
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
    expect(wf.refineSigmas).toMatchObject({ class_type: "BasicScheduler", inputs: { model: ["unet", 0], scheduler: "simple", steps: 4, denoise: 0.3 } });
    expect(wf.refineSample).toEqual({
      class_type: "MMH3UltimateUpscale",
      inputs: { model: ["unet", 0], conditioning: ["refineCond", 0], latent: ["sample", 0], noise: ["noise", 0], sampler: ["sampler", 0], sigmas: ["refineSigmas", 0], cfg: 1, latent_upscale_param: ["upParams", 0] },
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
    expect(buildSegmentGraph({ ...at720, model: "fast", fastModel: omni }).workflow.refineSigmas.inputs.model).toEqual(["sparse", 0]);
    expect(buildSegmentGraph({ ...at720, model: "fast", fastModel: e6 }).workflow.refineSample.inputs.model).toEqual(["sparse", 0]);
  });
  it("with Motion: pins the context at the refine size too, trims refined picture with first-pass audio", () => {
    const { workflow: wf } = buildSegmentGraph({ ...at720, mode: "frames", last: "l.png", motion: { video: "p.mp4", ctx: 22, actx: 22 } });
    expect(wf.refineShiftGuides.inputs).toMatchObject({ positive: ["refineCond", 0], last_frame_index: 145 });
    expect(wf.refineCond.inputs.first_frame).toBeUndefined();
    expect(wf.refineMotion.inputs).toMatchObject({ conditioning: ["refineShiftGuides", 0], latent: ["refineCond", 1], context_frames: ["prevParts", 0] });
    expect(wf.refineSample.inputs.conditioning).toEqual(["refineMotion", 0]);
    expect(wf.keep.inputs.image).toEqual(["decode", 0]);
    expect(wf.trim.inputs).toMatchObject({ images: ["keep", 0], trim_frames: ["motion", 1], audio: ["keepAudio", 0] });
    expect(wf.outFit.inputs.image).toEqual(["trim", 0]);
  });
  it("rejects a refine canvas H3 cannot patch", () => {
    expect(() => buildSegmentGraph({ ...at720, refine: { ...refine, height: 1080 } })).toThrow("32");
  });
});

describe("buildSegmentGraph — live preview", () => {
  // TAEH3 can only decode a prefix of the clip short of all of it, so the preview asks for every frame (KJ's max).
  it("previews the whole clip in real time on the first pass; Refine samples without it (high-res decodes are costly)", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, preview: true, refine: { width: 1920, height: 1088, steps: 4, denoise: 0.3 }, width: 1280, height: 736 });
    expect(wf.preview).toEqual({
      class_type: "ModelPreviewOverrideKJ",
      inputs: { model: ["unet", 0], max_resolution: 512, jpeg_quality: 80, suppress_default_preview: true, preview_frames: 1024, preview_fps: 24, tiny_vae: "taeh3.safetensors" },
    });
    expect(wf.guider.inputs.model).toEqual(["preview", 0]);
    expect(wf.sigmas.inputs.model).toEqual(["preview", 0]);
    expect(wf.refineSample.inputs.model).toEqual(["unet", 0]);
    expect(wf.refineSigmas.inputs.model).toEqual(["unet", 0]);
    const fast = buildSegmentGraph({ ...base, model: "fast", fastModel: omni, preview: true }).workflow;
    expect(fast.preview.inputs.model).toEqual(["sparse", 0]);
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
        images: ["decode", 0], model: ["unet", 0], clip: ["clip", 0], vae: ["vae", 0], audio_vae: ["audioVae", 0], prompt: "雨夜城市航拍", seed: 7,
        detector: "face_yolov8m.pt", denoise: 0.4, steps: 8, canvas_mode: "auto_capped_768", paste_region: "face_only", fade_head: 0,
      },
    });
    expect(wf.outFit.inputs.image).toEqual(["faceFix", 0]);
  });
  it("Fast refines the face in its own step count (Omni 8, ErosMax β6 10); Standard keeps 8", () => {
    const steps = (a: Partial<SegmentGraphArgs>) => buildSegmentGraph({ ...base, ...a, faceFix: true }).workflow.faceFix.inputs.steps;
    expect(steps({ model: "fast", fastModel: omni })).toBe(8);
    expect(steps({ model: "fast", fastModel: e6 })).toBe(10);
    expect(steps({ model: "standard" })).toBe(8);
  });
  it("with Motion: refines after the trim and fades the head back at the seam; refs feed the face pass", () => {
    const refs = { images: ["a.png", "b.png"], videos: [], audios: [] };
    const wf = buildSegmentGraph({ ...base, mode: "ref", refs, motion: { video: "p.mp4", ctx: 22, actx: 22 }, faceFix: true }).workflow;
    expect(wf.faceFix.inputs).toMatchObject({ images: ["trim", 0], fade_head: 12, ref_image_1: ["ri0", 0], ref_image_2: ["ri1", 0] });
    expect(wf.video.inputs.images).toEqual(["faceFix", 0]);
  });
});

describe("buildSegmentGraph — a chosen LoRA on the FL2VA / REF2VA base model", () => {
  const base_ = (mode: "text" | "frames"): SegmentGraphArgs => ({ ...base, mode, ...(mode === "frames" ? { first: "f.png" } : {}) });
  const kitchen = "comfy kitchen attention" as const;
  const lora = "minimaxh3/some_turbo_lora.safetensors";
  it("Fast · Turbo: UNET → the LoRA → comfy kitchen attention, sampled as given; the preview wraps the patched model", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast", lora: { file: lora, steps: 8, sampler: "res_multistep", attention: kitchen }, preview: true });
    expect(wf.unet.inputs.unet_name).toBe(H3.fl2va);
    expect(wf.lora).toEqual({ class_type: "LoraLoaderModelOnly", inputs: { model: ["unet", 0], lora_name: lora, strength_model: 1 } });
    expect(wf.attention).toEqual({ class_type: "ModelAttentionBackend", inputs: { model: ["lora", 0], attention: kitchen } });
    expect(wf.sparse).toBeUndefined();
    expect(wf.shift).toBeUndefined();
    expect(wf.preview.inputs.model).toEqual(["attention", 0]);
    expect(wf.sampler.inputs.sampler_name).toBe("res_multistep");
    expect(wf.sigmas.inputs).toMatchObject({ model: ["preview", 0], steps: 8, scheduler: "simple" });
  });
  it("a LoRA without its own sampling runs 8 steps euler, as lightx2v samples its distillations", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast", lora: { file: lora } });
    expect(wf.sampler.inputs.sampler_name).toBe("euler");
    expect(wf.sigmas.inputs.steps).toBe(8);
  });
  it("with VSA and a shift: LoRA → sigma shift → kitchen → VSA sparse attention, the official template order", () => {
    const { workflow: wf } = buildSegmentGraph({
      ...base, model: "fast", mode: "frames", first: "f.png", weights: "w6a8",
      lora: { file: lora, steps: 8, sampler: "euler", attention: kitchen, sparse: { keepPercent: 10, start: 0.2, end: 1 }, shift: { video: 6, audio: 3 } },
    });
    expect(wf.unet.inputs.unet_name).toBe(H3.fl2vaW6a8);
    expect(wf.shift.inputs).toEqual({ model: ["lora", 0], shift_video: 6, shift_audio: 3 });
    expect(wf.attention.inputs.model).toEqual(["shift", 0]);
    expect(wf.sparse.inputs).toMatchObject({ model: ["attention", 0], selection: "vsa", "selection.keep_percent": 10, start_percent: 0.2, end_percent: 1 });
    expect(wf.guider.inputs.model).toEqual(["sparse", 0]);
    expect(wf.sigmas.inputs).toMatchObject({ model: ["sparse", 0], steps: 8 });
    expect(wf.sampler.inputs.sampler_name).toBe("euler");
  });
  it("Fast with a LoRA in 引用: the 引用 base model and tag prefix, the LoRA's steps, and the face pass refines in them", () => {
    const refs = { images: ["a.png"], videos: [], audios: [] };
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "ref", model: "fast", refs, faceFix: true, lora: { file: lora, steps: 4, sampler: "euler", attention: kitchen } });
    expect(wf.model).toBeUndefined();
    expect(wf.unet.inputs.unet_name).toBe(H3.ref2va);
    expect(wf.lora.inputs.lora_name).toBe(lora);
    expect(String(wf.condition.inputs.prompt)).toMatch(/^使用 <Picture 1> 作为引用素材/);
    expect(wf.sigmas.inputs.steps).toBe(4);
    expect(wf.faceFix.inputs).toMatchObject({ steps: 4, model: ["attention", 0] });
  });
  it("the face pass refines at the sampling's own shift (FL2V 768p LoRAs: 6), else at the model's 12/3", () => {
    const face = (a: Partial<SegmentGraphArgs>) => buildSegmentGraph({ ...base, model: "fast", faceFix: true, ...a }).workflow.faceFix.inputs;
    expect(face({ lora: { file: lora, attention: kitchen, shift: { video: 6, audio: 3 } } })).toMatchObject({ shift_video: 6, shift_audio: 3 });
    expect(face({ lora: { file: lora, attention: kitchen } })).toMatchObject({ shift_video: 12, shift_audio: 3 });
    expect(face({ fastModel: e6 })).toMatchObject({ shift_video: 10, shift_audio: 3 });
    expect(face({ model: "standard" })).toMatchObject({ shift_video: 12, shift_audio: 3 });
  });
  it("the Refine pass samples the patched model too", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, lora: { file: lora, steps: 8, sampler: "euler", attention: kitchen }, refine: { width: 1920, height: 1088, steps: 3, denoise: 0.3 } });
    expect(wf.refineSample.inputs.model).toEqual(["attention", 0]);
  });
  it("a LoRA released with fixed sigmas (Pika H3 Flex) samples on exactly those, as ManualSigmas, under the live preview too", () => {
    const sigmas = [1, 0.972973, 0.923077, 0.8, 0.571429, 0.333333, 0];
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "ref", model: "fast", refs: { images: ["a.png"], videos: [], audios: [] }, faceFix: true, preview: true, lora: { file: lora, steps: 6, sampler: "lcm", sigmas } });
    expect(wf.lora.inputs).toMatchObject({ model: ["unet", 0], strength_model: 1 });
    expect(wf.sigmas).toEqual({ class_type: "ManualSigmas", inputs: { sigmas: "1, 0.972973, 0.923077, 0.8, 0.571429, 0.333333, 0" } });
    expect(wf.sampler.inputs.sampler_name).toBe("lcm");
    expect(wf.sample.inputs.sigmas).toEqual(["sigmas", 0]);
    expect(wf.guider.inputs.model).toEqual(["preview", 0]);
    expect(wf.shift).toBeUndefined();
    expect(wf.attention).toBeUndefined();
    expect(wf.faceFix.inputs).toMatchObject({ steps: 6, model: ["lora", 0] });
  });
});

describe("buildSegmentGraph — Fast · FastH3-Omni (Comfy-Org's video_fasth3_ominiref_r2v template)", () => {
  it("UNET → sigma shift 12/3 → comfy kitchen attention → VSA sparse from the first step, then 8 steps euler / simple", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, model: "fast", fastModel: omni, preview: true });
    expect(wf.model).toEqual({ class_type: "UNETLoader", inputs: { unet_name: H3.omni, weight_dtype: "default" } });
    expect(wf.shift.inputs).toEqual({ model: ["model", 0], shift_video: 12, shift_audio: 3 });
    expect(wf.attention.inputs).toEqual({ model: ["shift", 0], attention: "comfy kitchen attention" });
    expect(wf.sparse.inputs).toEqual({ model: ["attention", 0], selection: "vsa", "selection.keep_percent": 10, start_percent: 0, end_percent: 1, ...sparseIn });
    expect(wf.preview.inputs.model).toEqual(["sparse", 0]);
    expect(wf.sampler.inputs.sampler_name).toBe("euler");
    expect(wf.sigmas.inputs).toMatchObject({ model: ["preview", 0], steps: 8, scheduler: "simple" });
  });
  it("引用 conditions through the reference node with the tag prefix (the builder itself takes any mode)", () => {
    expect(buildSegmentGraph({ ...base, model: "fast", fastModel: omni }).workflow.condition.class_type).toBe("MiniMaxH3ImageToVideo");
    expect(buildSegmentGraph({ ...base, mode: "frames", first: "f.png", model: "fast", fastModel: omni }).workflow.condition.inputs.first_frame).toEqual(["first_fit", 0]);
    const ref = buildSegmentGraph({ ...base, mode: "ref", refs: { images: ["a.png"], videos: [], audios: [] }, model: "fast", fastModel: omni }).workflow;
    expect(ref.model.inputs.unet_name).toBe(H3.omni);
    expect(ref.condition.class_type).toBe("MiniMaxH3ReferenceToVideo");
    expect(String(ref.condition.inputs.prompt)).toMatch(/^使用 <Picture 1> 作为引用素材/);
  });
  it("the face pass refines in Omni's 8 steps", () => {
    expect(buildSegmentGraph({ ...base, model: "fast", fastModel: omni, faceFix: true }).workflow.faceFix.inputs.steps).toBe(8);
  });
});

describe("buildSegmentGraph — Fast · PRISM (the user's Director workflow)", () => {
  const prism = RECIPES.vid_fast_ref.find((r) => r.id === "fast-prism") as FastModel;
  it("UNET → sigma shift 10/3 → comfy kitchen attention → sol-attn sparse attention (tau 1.3 from 20%), then 8 steps euler / simple", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "ref", refs: { images: ["a.png"], videos: [], audios: [] }, model: "fast", fastModel: prism, preview: true });
    expect(wf.model).toEqual({ class_type: "UNETLoader", inputs: { unet_name: "minimaxh3/Minimax-h3_Singularity_x_10Eros-Max_PRISM_int8.safetensors", weight_dtype: "default" } });
    expect(wf.shift.inputs).toEqual({ model: ["model", 0], shift_video: 10, shift_audio: 3 });
    expect(wf.attention.inputs).toEqual({ model: ["shift", 0], attention: "comfy kitchen attention" });
    expect(wf.sparse).toEqual({ class_type: "BlockSparseAttention", inputs: { model: ["attention", 0], selection: "sol-attn", "selection.tau": 1.3, start_percent: 0.2, end_percent: 1, ...sparseIn } });
    expect(wf.sampler.inputs.sampler_name).toBe("euler");
    expect(wf.sigmas.inputs).toMatchObject({ model: ["preview", 0], steps: 8, scheduler: "simple" });
    expect(wf.condition.class_type).toBe("MiniMaxH3ReferenceToVideo");
  });
});

describe("buildSegmentGraph — 清晰增强", () => {
  it("runs NVIDIA RTX Deblur Ultra (Deno Custom Nodes) on the delivered frames: after the face pass and the crop, same size", () => {
    const { workflow: wf, samplerNode } = buildSegmentGraph({ ...base, faceFix: true, outputSize: { width: 1280, height: 720 }, sharpen: true });
    expect(wf.sharpen).toEqual({
      class_type: "DenoRTXVFXEasyUpscale",
      inputs: {
        images: ["outFit", 0], mode: "Deblur Ultra", resize_type: "Same Size", scale: 2, megapixels: 2, width: 1920, height: 1080,
        divisible_by: "1", device: 0, ratio_preset: "16:9", resize_method: "Center Crop (Fill)",
      },
    });
    expect(wf.outFit.inputs.image).toEqual(["faceFix", 0]);
    expect(wf.video.inputs.images).toEqual(["sharpen", 0]);
    expect(samplerNode).toBe("sample,faceFix");
  });
  it("is off unless asked for", () => {
    const { workflow: wf } = buildSegmentGraph(base);
    expect(wf.sharpen).toBeUndefined();
    expect(wf.video.inputs.images).toEqual(["decode", 0]);
  });
});

describe("buildSegmentGraph — Hybrid 45–49 + Orion4D finish (the user's Ref2VA look-fix workflow, 2026-10-27)", () => {
  const refs = { images: ["a.png"], videos: [], audios: [] };
  const hybrid = { start: 45, end: 49 };
  it("引用 loads FL2VA with REF2VA's AdaLN in blocks 45–49 (MiniMaxH3HybridLoader) instead of the REF2VA base", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "ref", refs, hybrid });
    expect(wf.unet).toEqual({
      class_type: "MiniMaxH3HybridLoader",
      inputs: { base_model: H3.fl2va, overlay_model: H3.ref2va, overlay_preset: "block_range_adaln", block_range_start: 45, block_range_end: 49, final_adaln_from_overlay: false, custom_overlays: "", custom_base: "", weight_dtype: "default" },
    });
    expect(wf.sigmas.inputs).toMatchObject({ model: ["unet", 0], steps: 20 });
    // Under a LoRA the LoRA patches the hybrid.
    const lora = buildSegmentGraph({ ...base, mode: "ref", refs, model: "fast", hybrid, lora: { file: "l.safetensors", attention: "comfy kitchen attention" } }).workflow;
    expect(lora.unet.class_type).toBe("MiniMaxH3HybridLoader");
    expect(lora.lora.inputs.model).toEqual(["unet", 0]);
    // Only 引用 has a REF2VA side: 文生 keeps its FL2VA loader.
    expect(buildSegmentGraph({ ...base, hybrid }).workflow.unet.class_type).toBe("UNETLoader");
  });
  it("the Orion4D finish (soft-portrait clarity, then a gentle Cineon-ish tone map) runs on the delivered frames, after the face pass and before the crop", () => {
    const { workflow: wf } = buildSegmentGraph({ ...base, mode: "ref", refs, width: 1280, height: 736, outputSize: { width: 1280, height: 720 }, faceFix: true, finish: "orion-soft" });
    // 16 frames at a time (comfy-nodes/h3v_orion_finish): Orion4D's own nodes take the whole batch, ~51 GB for 15 s.
    expect(wf.finish.class_type).toBe("H3VOrionFinish");
    expect(wf.finish.inputs).toMatchObject({ images: ["faceFix", 0], chunk: 16 });
    const clarity = JSON.parse(String(wf.finish.inputs.clarity));
    expect(clarity).toMatchObject({ node_type: "clarity", preset: "Soft Portrait Clarity" });
    expect(clarity.settings).toMatchObject({ clarity_strength: -0.2, clarity_radius: 24, midtone_softness: 0.35 });
    const tone = JSON.parse(String(wf.finish.inputs.tone));
    expect(tone).toMatchObject({ node_type: "color_fx_dctl_tone_mapper", preset: "Neutral Filmic" });
    expect(tone.settings).toMatchObject({ mode: "Cineon-ish", strength: 0.25, saturation: 0.9 });
    expect(Object.values(wf).some((n) => n.class_type.startsWith("Orion4D_FXMax"))).toBe(false);
    expect(wf.outFit.inputs.image).toEqual(["finish", 0]);
    expect(buildSegmentGraph({ ...base, mode: "ref", refs }).workflow.finish).toBeUndefined();
  });
});
