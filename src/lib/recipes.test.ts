import { describe, expect, it } from "vitest";
import { CAPS, DEFAULT_FEATURES, DEFAULT_WORKFLOWS, FEATS, featureOn, normalizeFeatures, normalizeWorkflows, recipeFor, RECIPES, segmentWorkflowName, videoCap } from "./recipes";

describe("recipes", () => {
  it("every capability defaults to a real recipe", () => {
    for (const c of CAPS) expect(RECIPES[c.k].map((r) => r.id)).toContain(DEFAULT_WORKFLOWS[c.k]);
    expect(FEATS.map((f) => f.k)).toEqual(["tools", "queue", "rewrite", "krea", "moss", "wfHint", "comfyStatus"]);
    expect(CAPS.map((c) => c.k)).not.toContain("img_t2i_krea_free");
    expect(RECIPES.img_t2i_krea.map((r) => r.label)).toEqual(["Krea2 Turbo · Realism LoRA", "Krea2 Turbo · TextFusion LoRA", "Krea 2 Turbo Free"]);
  });
  it("a config picks one recipe per capability; the factory defaults are the standard ones (the former Prod column)", () => {
    const c = { workflows: DEFAULT_WORKFLOWS, features: DEFAULT_FEATURES };
    expect(recipeFor(c, "img_t2i_qwen")).toMatchObject({ id: "qwen-25", steps: 25 });
    expect(recipeFor(c, "vid_ref")).toMatchObject({ weights: "int8" });
    expect(recipeFor({ workflows: { ...DEFAULT_WORKFLOWS, vid_text: "h3-w6a8" } }, "vid_text")).toMatchObject({ weights: "w6a8" });
    expect(recipeFor({ workflows: { ...DEFAULT_WORKFLOWS, img_t2i_qwen: "gone" } }, "img_t2i_qwen").id).toBe("qwen-25"); // unknown → first
  });
  it("feature visibility is one switch per module; stable modules on, experimental ones off by default", () => {
    const c = { features: DEFAULT_FEATURES };
    expect(featureOn(c, "queue")).toBe(true);
    expect(featureOn(c, "krea")).toBe(false);
    expect(featureOn({ features: { ...DEFAULT_FEATURES, krea: true } }, "krea")).toBe(true);
    expect(DEFAULT_FEATURES).toEqual({ tools: false, queue: true, rewrite: true, krea: false, moss: true, wfHint: false, comfyStatus: false });
  });
  it("normalises stored workflows and features: unknown recipes and missing keys fall back to the defaults", () => {
    const wf = normalizeWorkflows({ img_t2i_qwen: "qwen-12", voice_design: "gone", nope: "x" });
    expect(wf.img_t2i_qwen).toBe("qwen-12");
    expect(wf.voice_design).toBe(DEFAULT_WORKFLOWS.voice_design);
    expect(Object.keys(wf)).toEqual(CAPS.map((c) => c.k));
    const ft = normalizeFeatures({ krea: true, queue: "yes" });
    expect(ft).toEqual({ ...DEFAULT_FEATURES, krea: true });
    expect(normalizeWorkflows(undefined)).toEqual(DEFAULT_WORKFLOWS);
  });
  it("文生图 · MOSS Image SFT: the official 50 steps by default; DMD2 8 steps and the heretic encoder, alone or together, as options", () => {
    expect(CAPS.filter((c) => c.g === "图片").map((c) => c.k)).toEqual(["img_t2i_qwen", "img_t2i_krea", "img_t2i_moss", "img_edit"]);
    expect(CAPS.find((c) => c.k === "img_t2i_moss")!.l).toBe("文生图 · MOSS Image SFT");
    expect(RECIPES.img_t2i_moss.map((r) => [r.id, r.short])).toEqual([
      ["moss-sft-50", "SFT 50 步"], ["moss-sft-dmd2", "DMD2 8 步"], ["moss-sft-50-heretic", "SFT 50 步 · heretic"], ["moss-sft-dmd2-heretic", "DMD2 8 步 · heretic"],
    ]);
    expect(DEFAULT_WORKFLOWS.img_t2i_moss).toBe("moss-sft-50");
    expect(RECIPES.img_t2i_moss[0]).toMatchObject({ steps: 50, cfg: 3 });
    expect(RECIPES.img_t2i_moss[1]).toMatchObject({ steps: 8, cfg: 1, lora: "moss/8-steps-dmd2-lora.safetensors" });
    expect(RECIPES.img_t2i_moss[2]).toMatchObject({ steps: 50, cfg: 3, clip: "moss/qwen3.5_9b_ultra_uncensored_heretic_int8_convrot.safetensors" });
    expect(RECIPES.img_t2i_moss[3]).toMatchObject({ steps: 8, cfg: 1, lora: "moss/8-steps-dmd2-lora.safetensors", clip: "moss/qwen3.5_9b_ultra_uncensored_heretic_int8_convrot.safetensors" });
  });
  it("功能 · FaceSwap is a capability with HeadSwap recipes; the 功能分页 is off by default", () => {
    expect(CAPS.at(-1)).toEqual({ k: "faceswap", g: "功能", l: "FaceSwap" });
    expect(RECIPES.faceswap.map((r) => r.id)).toEqual(["headswap-bf16", "headswap-int8"]);
    expect(recipeFor({ workflows: DEFAULT_WORKFLOWS }, "faceswap")).toMatchObject({ id: "headswap-bf16", unet: "qwenimg21/qwen_image_2.1_bf16.safetensors" });
    expect(DEFAULT_FEATURES.tools).toBe(false);
  });
  it("every video mode has its own row per tier, 9 in all, so each workflow can be tuned on its own", () => {
    expect(CAPS.filter((c) => c.g === "视频").map((c) => [c.k, c.l])).toEqual([
      ["vid_text", "H3 · 标准 · 文生视频"], ["vid_frames", "H3 · 标准 · 首尾帧"], ["vid_ref", "H3 · 标准 · 引用"],
      ["vid_turbo_text", "H3 · Turbo · 文生视频"], ["vid_turbo_frames", "H3 · Turbo · 首尾帧"], ["vid_turbo_ref", "H3 · Turbo · 引用"],
      ["vid_fast", "H3 · Fast · 文生视频"], ["vid_fast_frames", "H3 · Fast · 首尾帧"], ["vid_fast_ref", "H3 · Fast · 引用"],
    ]);
    expect(videoCap("text", "standard")).toBe("vid_text");
    expect(videoCap("frames", "turbo")).toBe("vid_turbo_frames");
    expect(videoCap("text", "fast")).toBe("vid_fast");
    expect(videoCap("ref", "fast")).toBe("vid_fast_ref");
    // 标准 picks weights; Turbo and Fast rows have their own lists per mode (the LoRAs differ between FL2V and REF2V).
    for (const k of ["vid_frames", "vid_ref"] as const) expect(RECIPES[k]).toBe(RECIPES.vid_text);
    for (const k of ["vid_turbo_text", "vid_turbo_frames", "vid_turbo_ref"] as const) expect(DEFAULT_WORKFLOWS[k]).toBe("turbo-kitchen");
    for (const k of ["vid_fast", "vid_fast_frames", "vid_fast_ref"] as const) expect(DEFAULT_WORKFLOWS[k]).toBe("fast-omni");
    for (const k of ["vid_text", "vid_frames", "vid_ref"] as const) expect(DEFAULT_WORKFLOWS[k]).toBe("h3-int8");
    const wf = { ...DEFAULT_WORKFLOWS, vid_text: "h3-int8", vid_turbo_text: "h3-w6a8", vid_fast: "fast-erosmax6", vid_fast_frames: "fast-fused", vid_fast_ref: "fast-erosmax6-r2vsa" };
    const s = { workflows: wf };
    expect(segmentWorkflowName(s, "text", "standard")).toBe("H3 · 文生视频 · 标准 · INT8");
    expect(segmentWorkflowName(s, "text", "turbo")).toBe("H3 · 文生视频 · Turbo · W6A8");
    expect(segmentWorkflowName(s, "text", "fast")).toBe("H3 · 文生视频 · Fast · ErosMax β6");
    expect(segmentWorkflowName(s, "frames", "fast")).toBe("H3 · 首尾帧生视频 · Fast · 融合");
    expect(segmentWorkflowName(s, "ref", "fast")).toBe("H3 · 参考生视频 · Fast · β6 R2V-VSA");
  });
  it("H3 Fast: FastH3-Omni (default), the 4-step LoRA on the base model, Singularity, then the merged models", () => {
    const omni = { unet: "minimaxh3/fasth3_omniref_8step_pruned_int8_convrot.safetensors", sparse: { keepPercent: 10, start: 0.2, end: 1 }, attention: "comfy kitchen attention", steps: 8, sampler: "euler", shift: { video: 12, audio: 3 }, refPrefix: true, short: "Omni" };
    const merged = ["fast-fused", "fast-erosmax", "fast-erosmax6", "fast-erosmax6-r2vsa"];
    for (const k of ["vid_fast", "vid_fast_frames", "vid_fast_ref"] as const) expect(RECIPES[k].map((r) => r.id)).toEqual(["fast-omni", "fast-lora4", "fast-singularity", "fast-singularity-w6a8", ...merged]);
    // The W6A8 file: same speed, 16 instead of 21 GB in GPU and RAM.
    const { label: _int8Label, ...int8 } = RECIPES.vid_fast[2];
    expect(RECIPES.vid_fast[3]).toEqual({ ...int8, id: "fast-singularity-w6a8", base: "minimaxh3/Minimax-h3_Singularity_ref2va_v2_pruned_w6a8.safetensors", short: "Singularity W6A8", label: RECIPES.vid_fast[3].label });
    expect(RECIPES.vid_fast[3].label).toBe("Fast · Singularity v2 W6A8 + REF2V 4 步 LoRA · comfy kitchen attention（省显存）");
    expect(RECIPES.vid_fast_ref[3].label).toBe("Fast · Singularity v2 W6A8 + REF2V 4 步 LoRA · comfy kitchen attention（省显存）（实验：可能丢参考图服装）");
    // Singularity lost the reference's clothes in every 引用 test (2026-10-22): 引用 offers it as an experiment that says so.
    expect(RECIPES.vid_fast_ref[2].label).toBe("Fast · Singularity v2 + REF2V 4 步 LoRA · comfy kitchen attention（实验：可能丢参考图服装）");
    expect(RECIPES.vid_fast[2].label).toBe("Fast · Singularity v2 + REF2V 4 步 LoRA · comfy kitchen attention");
    expect(RECIPES.vid_fast_ref[2]).toMatchObject({ base: RECIPES.vid_fast[2].base, lora: RECIPES.vid_fast[2].lora, steps: 4, short: "Singularity" });
    for (const k of ["vid_fast", "vid_fast_frames", "vid_fast_ref"] as const) expect(RECIPES[k][0]).toMatchObject(omni);
    // 极速: INT8 base + the 4-step distillation LoRA of the mode, comfy kitchen attention; FL2V trained at shift 6/3.
    const lora4 = { weights: "int8", steps: 4, sampler: "euler", attention: "comfy kitchen attention", short: "4 步 LoRA" };
    for (const k of ["vid_fast", "vid_fast_frames"] as const) expect(RECIPES[k][1]).toMatchObject({ ...lora4, lora: "minimaxh3/minimax_h3_fl2v_turbo_4step_v1.3_768p_comfyui_bf16.safetensors", shift: { video: 6, audio: 3 } });
    expect(RECIPES.vid_fast_ref[1]).toMatchObject({ ...lora4, lora: "minimaxh3/minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors" });
    expect(RECIPES.vid_fast_ref[1].shift).toBeUndefined();
    // Singularity v2 (REF2VA-based fine-tune) under the REF2V 4-step LoRA, euler 4, comfy kitchen attention.
    expect(RECIPES.vid_fast[2]).toMatchObject({
      base: "minimaxh3/Minimax-h3_Singularity_ref2va_v2_pruned_int8_convrot.safetensors", lora: "minimaxh3/minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors",
      steps: 4, sampler: "euler", attention: "comfy kitchen attention", short: "Singularity",
    });
    expect(RECIPES.vid_fast[2].unet).toBeUndefined();
    const fast = RECIPES.vid_fast_ref.slice(4);
    expect(fast[1]).toMatchObject({ unet: "minimaxh3/h3ErosMax_beta4.safetensors", attention: "pytorch attention", short: "ErosMax" });
    expect(fast[2]).toMatchObject({
      unet: "minimaxh3/h3ErosMax_beta6.safetensors", attention: "comfy kitchen attention", sparse: { keepPercent: 10, start: 0.2, end: 1 },
      steps: 10, sampler: "lcm", shift: { video: 10, audio: 3 }, short: "ErosMax β6", label: "Fast · ErosMax beta6 · VSA · 10 步 lcm",
    });
    // Ref2VA-VSA (Kablex/ComfyUI-Ref2VA-VSA): beta6 under its own file name (the gate transplant changes the model it
    // patches), FastH3 VSA gates at sparsity 0.90, no core sparse attention or attention backend; same sampling.
    expect(fast[3]).toEqual({
      id: "fast-erosmax6-r2vsa", label: "Fast · ErosMax beta6 · Ref2VA-VSA · 10 步 lcm（实验）", short: "β6 R2V-VSA",
      unet: "minimaxh3/h3ErosMax_beta6_r2vsa.safetensors", vsaGate: { file: "minimaxh3/fasth3_vsa_gate.safetensors", sparsity: 0.9 },
      steps: 10, sampler: "lcm", shift: { video: 10, audio: 3 },
    });
    const s = { workflows: DEFAULT_WORKFLOWS };
    expect(segmentWorkflowName(s, "text", "turbo")).toBe("H3 · 文生视频 · Turbo · INT8 · kitchen");
    expect(segmentWorkflowName(s, "ref", "fast")).toBe("H3 · 参考生视频 · Fast · Omni");
    expect(segmentWorkflowName({ workflows: { ...DEFAULT_WORKFLOWS, vid_fast_ref: "fast-lora4" } }, "ref", "fast")).toBe("H3 · 参考生视频 · Fast · 4 步 LoRA");
    expect(segmentWorkflowName({ workflows: { ...DEFAULT_WORKFLOWS, vid_fast: "fast-singularity" } }, "text", "fast")).toBe("H3 · 文生视频 · Fast · Singularity");
    const eros = { workflows: { ...DEFAULT_WORKFLOWS, vid_fast_frames: "fast-erosmax" } };
    expect(segmentWorkflowName(eros, "frames", "fast")).toBe("H3 · 首尾帧生视频 · Fast · ErosMax");
  });
  it("H3 Turbo: LoRA v1.0 with comfy kitchen attention by default; as before, W6A8, v1.1 768p, or v1.1 with VSA", () => {
    const v10 = { vid_turbo_text: "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16", vid_turbo_frames: "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16", vid_turbo_ref: "minimax_h3_ref2v_turbo_8step_v1.0_768p_comfyui_bf16" };
    const v11 = { vid_turbo_text: "minimax_h3_fl2v_turbo_8step_v1.1_768p_comfyui_bf16", vid_turbo_frames: "minimax_h3_fl2v_turbo_8step_v1.1_768p_comfyui_bf16", vid_turbo_ref: "minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16" };
    const kitchen = "comfy kitchen attention", vsa = { keepPercent: 10, start: 0.2, end: 1 };
    for (const k of ["vid_turbo_text", "vid_turbo_frames", "vid_turbo_ref"] as const) {
      const [def, now, w6a8, b, c] = RECIPES[k];
      expect(RECIPES[k].map((r) => r.id)).toEqual(["turbo-kitchen", "h3-int8", "h3-w6a8", "turbo-v11-kitchen", "turbo-v11-vsa"]);
      expect(def).toMatchObject({ weights: "int8", lora: `minimaxh3/${v10[k]}.safetensors`, steps: 8, sampler: "res_multistep", attention: kitchen, short: "INT8 · kitchen" });
      expect(def.sparse).toBeUndefined();
      // No LoRA field: the graph builder's own Turbo LoRA, as every config stored before these recipes expects.
      expect(now.lora).toBeUndefined();
      expect(w6a8).toMatchObject({ weights: "w6a8" });
      // v1.1 768p: euler; FL2V trained at video shift 6 (REF2V keeps 12/3).
      expect(b).toMatchObject({ weights: "int8", lora: `minimaxh3/${v11[k]}.safetensors`, steps: 8, sampler: "euler", attention: kitchen });
      expect(c).toMatchObject({ lora: b.lora, steps: 8, sampler: "euler", attention: kitchen, sparse: vsa });
      expect(b.shift).toEqual(k === "vid_turbo_ref" ? undefined : { video: 6, audio: 3 });
      expect(c.shift).toEqual(b.shift);
    }
  });
});
