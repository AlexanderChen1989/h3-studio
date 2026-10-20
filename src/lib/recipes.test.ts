import { describe, expect, it } from "vitest";
import { CAPS, DEFAULT_FEATURES, DEFAULT_WORKFLOWS, FEATS, featureOn, normalizeFeatures, normalizeWorkflows, recipeFor, RECIPES, segmentWorkflowName, videoCap } from "./recipes";

describe("recipes", () => {
  it("every capability defaults to a real recipe", () => {
    for (const c of CAPS) expect(RECIPES[c.k].map((r) => r.id)).toContain(DEFAULT_WORKFLOWS[c.k]);
    expect(FEATS.map((f) => f.k)).toEqual(["tools", "queue", "rewrite", "krea", "wfHint", "comfyStatus"]);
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
    expect(DEFAULT_FEATURES).toEqual({ tools: false, queue: true, rewrite: true, krea: false, wfHint: false, comfyStatus: false });
  });
  it("normalises stored workflows and features: unknown recipes and missing keys fall back to the defaults", () => {
    const wf = normalizeWorkflows({ img_t2i_qwen: "qwen-12", tts: "gone", nope: "x" });
    expect(wf.img_t2i_qwen).toBe("qwen-12");
    expect(wf.tts).toBe(DEFAULT_WORKFLOWS.tts);
    expect(Object.keys(wf)).toEqual(CAPS.map((c) => c.k));
    const ft = normalizeFeatures({ krea: true, queue: "yes" });
    expect(ft).toEqual({ ...DEFAULT_FEATURES, krea: true });
    expect(normalizeWorkflows(undefined)).toEqual(DEFAULT_WORKFLOWS);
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
    // Same choices as before the split: weights for 标准 / Turbo, base models for Fast; defaults unchanged.
    for (const k of ["vid_frames", "vid_ref", "vid_turbo_text", "vid_turbo_frames", "vid_turbo_ref"] as const) expect(RECIPES[k]).toBe(RECIPES.vid_text);
    for (const k of ["vid_fast_frames", "vid_fast_ref"] as const) expect(RECIPES[k]).toBe(RECIPES.vid_fast);
    for (const k of ["vid_turbo_text", "vid_turbo_frames", "vid_turbo_ref"] as const) expect(DEFAULT_WORKFLOWS[k]).toBe("h3-int8");
    for (const k of ["vid_fast_frames", "vid_fast_ref"] as const) expect(DEFAULT_WORKFLOWS[k]).toBe("fast-erosmax6");
    const wf = { ...DEFAULT_WORKFLOWS, vid_text: "h3-int8", vid_turbo_text: "h3-w6a8", vid_fast_frames: "fast-fused", vid_fast_ref: "fast-erosmax6-r2vsa" };
    const s = { workflows: wf };
    expect(segmentWorkflowName(s, "text", "standard")).toBe("H3 · 文生视频 · 标准 · INT8");
    expect(segmentWorkflowName(s, "text", "turbo")).toBe("H3 · 文生视频 · Turbo · W6A8");
    expect(segmentWorkflowName(s, "text", "fast")).toBe("H3 · 文生视频 · Fast · ErosMax β6");
    expect(segmentWorkflowName(s, "frames", "fast")).toBe("H3 · 首尾帧生视频 · Fast · 融合");
    expect(segmentWorkflowName(s, "ref", "fast")).toBe("H3 · 参考生视频 · Fast · β6 R2V-VSA");
  });
  it("H3 Fast base models: ErosMax beta6 (default), fused, ErosMax beta4 or beta6 · Ref2VA-VSA", () => {
    expect(RECIPES.vid_fast.map((r) => r.id)).toEqual(["fast-fused", "fast-erosmax", "fast-erosmax6", "fast-erosmax6-r2vsa"]);
    expect(RECIPES.vid_fast[1]).toMatchObject({ unet: "minimaxh3/h3ErosMax_beta4.safetensors", attention: "pytorch attention", short: "ErosMax" });
    expect(RECIPES.vid_fast[2]).toMatchObject({
      unet: "minimaxh3/h3ErosMax_beta6.safetensors", attention: "comfy kitchen attention", sparse: { keepPercent: 10, start: 0.2, end: 1 },
      steps: 10, sampler: "lcm", shift: { video: 10, audio: 3 }, short: "ErosMax β6", label: "Fast · ErosMax beta6 · VSA · 10 步 lcm",
    });
    // Ref2VA-VSA (Kablex/ComfyUI-Ref2VA-VSA): beta6 under its own file name (the gate transplant changes the model it
    // patches), FastH3 VSA gates at sparsity 0.90, no core sparse attention or attention backend; same sampling.
    expect(RECIPES.vid_fast[3]).toEqual({
      id: "fast-erosmax6-r2vsa", label: "Fast · ErosMax beta6 · Ref2VA-VSA · 10 步 lcm（实验）", short: "β6 R2V-VSA",
      unet: "minimaxh3/h3ErosMax_beta6_r2vsa.safetensors", vsaGate: { file: "minimaxh3/fasth3_vsa_gate.safetensors", sparsity: 0.9 },
      steps: 10, sampler: "lcm", shift: { video: 10, audio: 3 },
    });
    expect(DEFAULT_WORKFLOWS.vid_fast).toBe("fast-erosmax6");
    const s = { workflows: DEFAULT_WORKFLOWS };
    expect(segmentWorkflowName(s, "text", "turbo")).toBe("H3 · 文生视频 · Turbo · INT8");
    expect(segmentWorkflowName(s, "ref", "fast")).toBe("H3 · 参考生视频 · Fast · ErosMax β6");
    const eros = { workflows: { ...DEFAULT_WORKFLOWS, vid_fast_frames: "fast-erosmax" } };
    expect(segmentWorkflowName(eros, "frames", "fast")).toBe("H3 · 首尾帧生视频 · Fast · ErosMax");
  });
});
