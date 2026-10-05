import { describe, expect, it } from "vitest";
import { buildSegmentGraph, type SegmentGraphArgs } from "./h3";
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
