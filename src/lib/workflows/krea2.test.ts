import { describe, expect, it } from "vitest";
import { buildKrea2Image } from "./krea2";
import { KREA2, KREA2_FREE } from "./models";

describe("buildKrea2Image", () => {
  it("mirrors the Krea 2 Turbo t2i recipe without the SageAttention patch: realism LoRA, 12-step exp_heun_2_x0_sde, zeroed negative", () => {
    const { workflow: wf, samplerNode } = buildKrea2Image({ prompt: "雨夜霓虹街口", width: 1344, height: 736, seed: 9, outputPrefix: "h3v/jb_k" });
    expect(samplerNode).toBe("sample");
    expect(wf.unet.inputs).toMatchObject({ unet_name: KREA2.unet });
    expect(Object.values(wf).map((n) => n.class_type)).not.toContain("PathchSageAttentionKJ");
    expect(wf.lora.inputs).toMatchObject({ model: ["unet", 0], lora_name: KREA2.lora, strength_model: 1 });
    expect(wf.clip.inputs).toMatchObject({ clip_name: KREA2.clip, type: "krea2" });
    expect(wf.negative).toMatchObject({ class_type: "ConditioningZeroOut", inputs: { conditioning: ["positive", 0] } });
    expect(wf.sample.inputs).toMatchObject({ model: ["lora", 0], seed: 9, steps: 12, cfg: 1, sampler_name: "exp_heun_2_x0_sde", scheduler: "simple", denoise: 1 });
    expect(wf.latent.inputs).toMatchObject({ width: 1344, height: 736 });
    expect(wf.decode.inputs.vae).toEqual(["vae", 0]);
    expect(wf.vae.inputs.vae_name).toBe(KREA2.vae);
    expect(wf.save.inputs).toMatchObject({ images: ["decode", 0], filename_prefix: "h3v/jb_k" });
  });
  it("uses the same canvas limits as Qwen", () => {
    expect(() => buildKrea2Image({ prompt: "x", width: 2560, height: 1440, seed: 1, outputPrefix: "p" })).toThrow("2.4");
    expect(() => buildKrea2Image({ prompt: " ", width: 1024, height: 1024, seed: 1, outputPrefix: "p" })).toThrow("提示词");
  });
});

describe("buildKrea2Image — LoRA variant", () => {
  it("can swap the realism LoRA for TextFusion", () => {
    const { workflow: wf } = buildKrea2Image({ prompt: "x", width: 1024, height: 1024, seed: 1, outputPrefix: "p", lora: "krea2/Krea2_TextFusion_Refusal_Reduction.safetensors" });
    expect(wf.lora.inputs.lora_name).toBe("krea2/Krea2_TextFusion_Refusal_Reduction.safetensors");
  });
});

describe("buildKrea2Image — Free variant", () => {
  it("swaps base model and LoRA and samples 10 steps euler when asked, keeping the heretic encoder", () => {
    const { workflow: wf } = buildKrea2Image({ prompt: "x", width: 1024, height: 1024, seed: 1, outputPrefix: "p", unet: KREA2_FREE.unet, lora: KREA2_FREE.lora, loraStrength: 0.6 });
    expect(wf.unet.inputs.unet_name).toBe("krea2/moodyKrea2MixUncensoredV8SEGoes_v80_int8.safetensors");
    expect(wf.lora.inputs).toMatchObject({ lora_name: "krea2/krea2_better_p_poses_v4.2.1.safetensors", strength_model: 0.6 });
    expect(Object.values(wf).filter((n) => n.class_type === "LoraLoaderModelOnly")).toHaveLength(1);
    expect(wf.clip.inputs.clip_name).toBe("krea2/qwen3-vl-4b-heretic_mxfp8.safetensors");
    const free = buildKrea2Image({ prompt: "x", width: 1024, height: 1024, seed: 1, outputPrefix: "p", unet: KREA2_FREE.unet, steps: 10, sampler: "euler" });
    expect(free.workflow.sample.inputs).toMatchObject({ steps: 10, sampler_name: "euler", scheduler: "simple", cfg: 1 });
    expect(wf.sample.inputs).toMatchObject({ steps: 12, sampler_name: "exp_heun_2_x0_sde" });
  });
});
