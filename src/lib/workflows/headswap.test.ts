import { describe, expect, it } from "vitest";
import { buildHeadSwap, HEADSWAP_PROMPT } from "./headswap";
import { HEADSWAP, QWEN } from "./models";

const base = { bodyImage: "h3v_jb_1_body.png", headImage: "h3v_jb_1_face.png", width: 1056, height: 1408, seed: 7, outputPrefix: "h3v/jb_1" };

describe("buildHeadSwap", () => {
  it("mirrors video-pc headswap.json: bf16 Qwen 2.1 + 8-step + bfs_head LoRAs, 8-step deis_2m", () => {
    const { workflow: wf, samplerNode } = buildHeadSwap(base);
    expect(samplerNode).toBe("sample");
    expect(wf.model.inputs).toMatchObject({ unet_name: "qwenimg21/qwen_image_2.1_bf16.safetensors" });
    expect(wf.speedLora.inputs).toMatchObject({ model: ["model", 0], lora_name: HEADSWAP.speedLora, strength_model: 1 });
    expect(wf.headLora.inputs).toMatchObject({ model: ["speedLora", 0], lora_name: "qwenimg21/bfs_head_v1.1_qwen_2.1.safetensors", strength_model: 1 });
    expect(wf.cache).toMatchObject({ class_type: "QwenImage21Cache", inputs: { model: ["headLora", 0], device: "auto", dtype: "default" } });
    expect(wf.sample.inputs).toMatchObject({ model: ["cache", 0], positive: ["encode", 0], negative: ["encode", 1], seed: 7, steps: 8, cfg: 1, sampler_name: "deis_2m", scheduler: "simple", denoise: 1 });
    expect(wf.clip.inputs).toMatchObject({ clip_name: QWEN.clip, type: "qwen_image" });
    expect(wf.vae.inputs.vae_name).toBe(QWEN.vae);
    expect(wf.save.inputs).toMatchObject({ images: ["decode", 0], filename_prefix: "h3v/jb_1" });
  });
  it("feeds Body as <image1> (cropped to the canvas) and Face as <image2> (fitted inside it)", () => {
    const { workflow: wf } = buildHeadSwap(base);
    expect(wf.body.inputs.image).toBe("h3v_jb_1_body.png");
    expect(wf.face.inputs.image).toBe("h3v_jb_1_face.png");
    expect(wf.bodyFit).toMatchObject({ class_type: "ImageResizeKJv2", inputs: { image: ["body", 0], width: 1056, height: 1408, keep_proportion: "crop", crop_position: "center", divisible_by: 32 } });
    expect(wf.faceFit).toMatchObject({ class_type: "ImageResizeKJv2", inputs: { image: ["face", 0], width: 1056, height: 1408, keep_proportion: "resize", divisible_by: 32 } });
    expect(wf.encode.inputs).toMatchObject({ prompt: HEADSWAP_PROMPT, negative_prompt: "", resolution: 0, vae: ["vae", 0], "images.image_1": ["bodyFit", 0], "images.image_2": ["faceFit", 0] });
    expect(HEADSWAP_PROMPT).toMatch(/^head_swap: start with <image1> as the base image/);
    expect(wf.latent.inputs).toMatchObject({ width: 1056, height: 1408, batch_size: 1 });
  });
  it("can run on the INT8 base model and rejects canvases Qwen cannot take", () => {
    expect(buildHeadSwap({ ...base, unet: QWEN.unet }).workflow.model.inputs.unet_name).toBe(QWEN.unet);
    expect(() => buildHeadSwap({ ...base, width: 2560, height: 1440 })).toThrow("2.4");
    expect(() => buildHeadSwap({ ...base, width: 1000 })).toThrow("32");
  });
});
