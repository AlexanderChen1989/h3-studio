import { describe, expect, it } from "vitest";
import { MOSS } from "./models";
import { buildMossImage } from "./moss";

describe("buildMossImage", () => {
  it("runs MOSS-Image SFT as OpenMOSS recommends: 50 steps, CFG 3, Euler, uncond skip at layer 22, Flux2 latent", () => {
    const { workflow: wf, samplerNode } = buildMossImage({ prompt: "雨夜街头的霓虹招牌", width: 1152, height: 1728, seed: 9, outputPrefix: "h3v/jb_m" });
    expect(samplerNode).toBe("sample");
    expect(wf.unet.inputs).toEqual({ unet_name: MOSS.unet, weight_dtype: "default" });
    expect(wf.lora).toBeUndefined();
    // nynxz's destripe LoRA takes out SFT's vertical colour stripes (strength 1.5 from 1024 px wide on).
    expect(wf.destripe).toEqual({ class_type: "LoraLoaderModelOnly", inputs: { model: ["unet", 0], lora_name: MOSS.destripeLora, strength_model: 1.5 } });
    expect(wf.slg).toEqual({ class_type: "SkipLayerGuidanceDiTSimple", inputs: { model: ["destripe", 0], double_layers: "", single_layers: "22", start_percent: 0, end_percent: 1 } });
    expect(wf.clip.inputs).toEqual({ clip_name: MOSS.clip, type: "moss_image", device: "default" });
    expect(wf.positive.inputs).toEqual({ text: "雨夜街头的霓虹招牌", clip: ["clip", 0] });
    expect(wf.negative).toEqual({ class_type: "CLIPTextEncode", inputs: { text: MOSS.negative, clip: ["clip", 0] } });
    expect(wf.latent).toEqual({ class_type: "EmptyFlux2LatentImage", inputs: { width: 1152, height: 1728, batch_size: 1 } });
    expect(wf.sample.inputs).toMatchObject({ model: ["slg", 0], positive: ["positive", 0], negative: ["negative", 0], latent_image: ["latent", 0], seed: 9, steps: 50, cfg: 3, sampler_name: "euler", scheduler: "simple", denoise: 1 });
    expect(wf.vae.inputs.vae_name).toBe(MOSS.vae);
    expect(wf.decode.inputs).toEqual({ samples: ["sample", 0], vae: ["vae", 0] });
    expect(wf.save.inputs).toEqual({ images: ["decode", 0], filename_prefix: "h3v/jb_m" });
  });

  it("DMD2: the 8-step LoRA patched on before the skip, CFG 1", () => {
    const { workflow: wf } = buildMossImage({ prompt: "x", width: 1024, height: 1024, seed: 1, outputPrefix: "p", lora: MOSS.dmd2Lora, steps: 8, cfg: 1 });
    expect(wf.lora.inputs).toEqual({ model: ["unet", 0], lora_name: MOSS.dmd2Lora, strength_model: 1 });
    expect(wf.destripe.inputs.model).toEqual(["lora", 0]);
    expect(wf.slg.inputs.model).toEqual(["destripe", 0]);
    expect(wf.sample.inputs).toMatchObject({ steps: 8, cfg: 1 });
  });

  it("destripes at 1.0 up to 768 px wide, as its author tuned it", () => {
    expect(buildMossImage({ prompt: "x", width: 768, height: 1344, seed: 1, outputPrefix: "p" }).workflow.destripe.inputs.strength_model).toBe(1);
    expect(buildMossImage({ prompt: "x", width: 1024, height: 1024, seed: 1, outputPrefix: "p" }).workflow.destripe.inputs.strength_model).toBe(1.5);
  });

  it("can use another text encoder", () => {
    const { workflow: wf } = buildMossImage({ prompt: "x", width: 1024, height: 1024, seed: 1, outputPrefix: "p", clip: MOSS.clipHeretic });
    expect(wf.clip.inputs.clip_name).toBe(MOSS.clipHeretic);
  });

  it("needs a prompt and a canvas of 16-pixel multiples within 0.25–4 MP", () => {
    expect(() => buildMossImage({ prompt: " ", width: 1024, height: 1024, seed: 1, outputPrefix: "p" })).toThrow("提示词");
    expect(() => buildMossImage({ prompt: "x", width: 1000, height: 1024, seed: 1, outputPrefix: "p" })).toThrow("16");
    expect(() => buildMossImage({ prompt: "x", width: 2560, height: 2048, seed: 1, outputPrefix: "p" })).toThrow("4 MP");
    expect(() => buildMossImage({ prompt: "x", width: 256, height: 256, seed: 1, outputPrefix: "p" })).toThrow("0.25");
  });
});
