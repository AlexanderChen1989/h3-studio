import { describe, expect, it } from "vitest";
import { CAPS, DEFAULT_FEATURES, DEFAULT_WORKFLOWS, FEATS, featureOn, mergeRunMode, recipeFor, RECIPES, segmentWorkflowName, videoCap } from "./run-mode";

describe("run mode", () => {
  it("every capability defaults to a real recipe in both modes", () => {
    for (const c of CAPS) for (const m of ["dev", "prod"] as const) expect(RECIPES[c.k].map((r) => r.id)).toContain(DEFAULT_WORKFLOWS[c.k][m]);
    expect(FEATS.map((f) => f.k)).toEqual(["tools", "queue", "rewrite", "krea", "wfHint", "comfyStatus"]);
    expect(CAPS.map((c) => c.k)).not.toContain("img_t2i_krea_free");
    expect(RECIPES.img_t2i_krea.map((r) => r.label)).toEqual(["Krea2 Turbo · Realism LoRA", "Krea2 Turbo · TextFusion LoRA", "Krea 2 Turbo Free"]);
  });
  it("dev uses the lighter variants, prod the standard ones", () => {
    const dev = { runMode: "dev" as const, workflows: DEFAULT_WORKFLOWS, features: DEFAULT_FEATURES };
    const prod = { ...dev, runMode: "prod" as const };
    expect(recipeFor(dev, "img_t2i_qwen")).toMatchObject({ id: "qwen-12", steps: 12 });
    expect(recipeFor(prod, "img_t2i_qwen")).toMatchObject({ id: "qwen-25", steps: 25 });
    expect(recipeFor(dev, "vid_text")).toMatchObject({ weights: "w6a8" });
    expect(recipeFor(prod, "vid_ref")).toMatchObject({ weights: "int8" });
  });
  it("feature visibility follows the current mode, as in the design", () => {
    const s = { runMode: "prod" as const, workflows: DEFAULT_WORKFLOWS, features: DEFAULT_FEATURES };
    expect(featureOn(s, "queue")).toBe(true);
    expect(featureOn(s, "krea")).toBe(false);
    expect(featureOn({ ...s, runMode: "dev" }, "krea")).toBe(true);
  });
  it("merges partial or stale stored config with the defaults", () => {
    const m = mergeRunMode({ runMode: "weird", workflows: { img_t2i_qwen: { dev: "qwen-25" }, tts: { dev: "gone", prod: "s2-pro-fp8" } }, features: { krea: { prod: true } } });
    expect(m.runMode).toBe("dev");
    expect(m.workflows.img_t2i_qwen).toEqual({ dev: "qwen-25", prod: "qwen-25" });
    expect(m.workflows.tts.dev).toBe(DEFAULT_WORKFLOWS.tts.dev);
    expect(m.features.krea).toEqual({ dev: true, prod: true });
  });
  it("功能 · FaceSwap is a capability with HeadSwap recipes; the 功能分页 is Dev-only by default", () => {
    expect(CAPS.at(-1)).toEqual({ k: "faceswap", g: "功能", l: "FaceSwap" });
    expect(RECIPES.faceswap.map((r) => r.id)).toEqual(["headswap-bf16", "headswap-int8"]);
    const dev = { runMode: "dev" as const, workflows: DEFAULT_WORKFLOWS, features: DEFAULT_FEATURES };
    expect(recipeFor(dev, "faceswap")).toMatchObject({ id: "headswap-bf16", unet: "qwenimg21/qwen_image_2.1_bf16.safetensors" });
    expect(recipeFor({ ...dev, runMode: "prod" }, "faceswap").id).toBe("headswap-bf16");
    expect(DEFAULT_FEATURES.tools).toEqual({ dev: true, prod: false });
    expect(mergeRunMode({}).features.tools).toEqual({ dev: true, prod: false });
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
    for (const k of ["vid_turbo_text", "vid_turbo_frames", "vid_turbo_ref"] as const) expect(DEFAULT_WORKFLOWS[k]).toEqual({ dev: "h3-w6a8", prod: "h3-int8" });
    for (const k of ["vid_fast_frames", "vid_fast_ref"] as const) expect(DEFAULT_WORKFLOWS[k]).toEqual({ dev: "fast-erosmax6", prod: "fast-erosmax6" });
    const wf = {
      ...DEFAULT_WORKFLOWS, vid_text: { dev: "h3-int8", prod: "h3-int8" }, vid_turbo_text: { dev: "h3-w6a8", prod: "h3-w6a8" },
      vid_fast_frames: { dev: "fast-fused", prod: "fast-fused" }, vid_fast_ref: { dev: "fast-erosmax6-r2vsa", prod: "fast-erosmax6-r2vsa" },
    };
    const s = { runMode: "prod" as const, workflows: wf, features: DEFAULT_FEATURES };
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
    expect(DEFAULT_WORKFLOWS.vid_fast).toEqual({ dev: "fast-erosmax6", prod: "fast-erosmax6" });
    const s = { runMode: "dev" as const, workflows: DEFAULT_WORKFLOWS, features: DEFAULT_FEATURES };
    expect(segmentWorkflowName(s, "text", "turbo")).toBe("H3 · 文生视频 · Turbo · W6A8");
    expect(segmentWorkflowName(s, "ref", "fast")).toBe("H3 · 参考生视频 · Fast · ErosMax β6");
    const eros = { ...s, workflows: { ...DEFAULT_WORKFLOWS, vid_fast_frames: { dev: "fast-erosmax", prod: "fast-fused" } } };
    expect(segmentWorkflowName(eros, "frames", "fast")).toBe("H3 · 首尾帧生视频 · Fast · ErosMax");
  });
});
