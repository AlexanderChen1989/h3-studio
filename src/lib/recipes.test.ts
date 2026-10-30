import { describe, expect, it } from "vitest";
import { CAPS, DEFAULT_FEATURES, DEFAULT_WORKFLOWS, FEATS, featureOn, minMpFor, normalizeFeatures, resFloorIssue, normalizeWorkflows, recipeFor, RECIPES, segmentWorkflowName, videoCap } from "./recipes";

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
  it("every video mode has its own row per tier (标准, Fast), 6 in all, so each workflow can be tuned on its own", () => {
    expect(CAPS.filter((c) => c.g === "视频").map((c) => [c.k, c.l])).toEqual([
      ["vid_text", "H3 · 标准 · 文生视频"], ["vid_frames", "H3 · 标准 · 首尾帧"], ["vid_ref", "H3 · 标准 · 引用"],
      ["vid_fast", "H3 · Fast · 文生视频"], ["vid_fast_frames", "H3 · Fast · 首尾帧"], ["vid_fast_ref", "H3 · Fast · 引用"],
    ]);
    expect(videoCap("text", "standard")).toBe("vid_text");
    expect(videoCap("frames", "standard")).toBe("vid_frames");
    expect(videoCap("text", "fast")).toBe("vid_fast");
    expect(videoCap("ref", "fast")).toBe("vid_fast_ref");
    // 标准 picks weights; Fast rows have their own lists per mode (the LoRAs differ between FL2V and REF2V).
    expect(RECIPES.vid_frames).toBe(RECIPES.vid_text);
    // 引用 adds the hybrid (FL2VA with REF2VA's AdaLN in blocks 45–49) with the Orion4D finish.
    expect(RECIPES.vid_ref).toEqual([...RECIPES.vid_text, {
      id: "h3-hybrid-orion", label: "H3 · INT8 · Hybrid 45–49（FL2VA + REF2VA AdaLN）+ Orion4D 柔肤调色", short: "Hybrid 45–49",
      weights: "int8", hybrid: { start: 45, end: 49 }, finish: "orion-soft",
    }]);
    for (const k of ["vid_fast", "vid_fast_frames"] as const) expect(DEFAULT_WORKFLOWS[k]).toBe("fast-v2");
    expect(DEFAULT_WORKFLOWS.vid_fast_ref).toBe("fast-omni");
    for (const k of ["vid_text", "vid_frames", "vid_ref"] as const) expect(DEFAULT_WORKFLOWS[k]).toBe("h3-int8");
    const wf = { ...DEFAULT_WORKFLOWS, vid_text: "h3-w6a8", vid_fast: "fast-erosmax6", vid_fast_frames: "turbo-v11-w6a8", vid_fast_ref: "turbo-v11-kitchen" };
    const s = { workflows: wf };
    expect(segmentWorkflowName(s, "text", "standard")).toBe("H3 · 文生视频 · 标准 · W6A8");
    expect(segmentWorkflowName(s, "text", "fast")).toBe("H3 · 文生视频 · Fast · ErosMax β6");
    expect(segmentWorkflowName(s, "frames", "fast")).toBe("H3 · 首尾帧生视频 · Fast · Turbo 8 步 W6A8");
    expect(segmentWorkflowName(s, "ref", "fast")).toBe("H3 · 参考生视频 · Fast · Turbo 8 步");
  });
  const id = (k: "vid_fast" | "vid_fast_frames" | "vid_fast_ref", rid: string) => RECIPES[k].find((r) => r.id === rid)!;
  it("H3 Fast as the model authors run them (2026-10-27): 文生 / 首尾帧 only FL2VA-trained models and ErosMax β6, 引用 the REF2VA ones", () => {
    // Comfy-Org's video_fasth3_ominiref_r2v template and FastVideo's contract: VSA from the first step, 8 steps euler, 12/3.
    const omni = { unet: "minimaxh3/fasth3_omniref_8step_pruned_int8_convrot.safetensors", sparse: { keepPercent: 10, start: 0, end: 1 }, attention: "comfy kitchen attention", steps: 8, sampler: "euler", shift: { video: 12, audio: 3 }, refPrefix: true, short: "Omni" };
    // Comfy-Org's video_fastvideo_fasth3_t2v / i2v templates: VSA 10 % from 20 %, 8 steps res_multistep, 10/3.
    const v2 = {
      id: "fast-v2", label: "Fast · FastH3 V2 · VSA + comfy kitchen attention · 8 步 res_multistep", short: "FastH3 V2",
      unet: "minimaxh3/fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors", sparse: { keepPercent: 10, start: 0.2, end: 1 }, attention: "comfy kitchen attention",
      steps: 8, sampler: "res_multistep", shift: { video: 10, audio: 3 },
    };
    // Omni (a REF2VA student) and PRISM (a merge of two Ref2VA fine-tunes) are 引用-only; ErosMax β6 stays everywhere.
    for (const k of ["vid_fast", "vid_fast_frames"] as const) {
      expect(RECIPES[k].map((r) => r.id)).toEqual(["fast-v2", "turbo-v11-kitchen", "turbo-v11-w6a8", "pika-flex", "fast-erosmax6"]);
      expect(RECIPES[k][0]).toEqual(v2);
    }
    expect(RECIPES.vid_fast_ref.map((r) => r.id)).toEqual(["fast-omni", "turbo-v11-kitchen", "turbo-v11-w6a8", "turbo-v10", "turbo-hybrid-orion", "pika-flex", "fast-prism", "fast-erosmax6"]);
    // The hybrid under the REF2V 8-step v1.1 LoRA, with the Orion4D finish (the user's Ref2VA look-fix workflow, 8 steps).
    expect(id("vid_fast_ref", "turbo-hybrid-orion")).toEqual({
      ...id("vid_fast_ref", "turbo-v11-kitchen"), id: "turbo-hybrid-orion", short: "Hybrid 45–49", hybrid: { start: 45, end: 49 }, finish: "orion-soft",
      label: "Fast · Turbo · Hybrid 45–49 + REF2V 8 步 LoRA v1.1 768p + Orion4D 柔肤调色 · euler",
    });
    expect(RECIPES.vid_fast_ref[0]).toMatchObject({ ...omni, label: "Fast · FastH3-Omni · VSA + comfy kitchen attention · 8 步 euler" });
    // ErosMax beta6 as its author runs it: 10/3, VSA 10 % from 20 %, 8–12 steps.
    expect(id("vid_fast_ref", "fast-erosmax6")).toMatchObject({
      unet: "minimaxh3/h3ErosMax_beta6.safetensors", attention: "comfy kitchen attention", sparse: { keepPercent: 10, start: 0.2, end: 1 },
      steps: 10, sampler: "lcm", shift: { video: 10, audio: 3 }, short: "ErosMax β6", label: "Fast · ErosMax beta6 · VSA · 10 步 lcm",
    });
    expect(segmentWorkflowName({ workflows: DEFAULT_WORKFLOWS }, "ref", "fast")).toBe("H3 · 参考生视频 · Fast · Omni");
    expect(segmentWorkflowName({ workflows: DEFAULT_WORKFLOWS }, "text", "fast")).toBe("H3 · 文生视频 · Fast · FastH3 V2");
    expect(segmentWorkflowName({ workflows: DEFAULT_WORKFLOWS }, "frames", "fast")).toBe("H3 · 首尾帧生视频 · Fast · FastH3 V2");
  });
  it("Fast · Pika H3 Flex (2026-10-31): Pika's FL2VA / Ref2VA LoRA on the INT8 base, 6 steps lcm on the release's fixed sigmas, as Comfy-Org's templates run it", () => {
    // Knots 1000/750/500/250/100/40/0 at video shift 12 (pika-flex-*-v1 manifests), as the templates' ManualSigmas.
    const sigmas = [1, 0.972973, 0.923077, 0.8, 0.571429, 0.333333, 0];
    for (const k of ["vid_fast", "vid_fast_frames"] as const) {
      expect(id(k, "pika-flex")).toEqual({
        id: "pika-flex", label: "Fast · Pika H3 Flex · INT8 + FL2VA LoRA · 6 步 lcm（官方 sigmas）", short: "Pika Flex",
        weights: "int8", lora: "minimaxh3/pika_h3_flex_fl2va_comfy_bf16.safetensors", steps: 6, sampler: "lcm", sigmas,
      });
    }
    expect(id("vid_fast_ref", "pika-flex")).toEqual({
      id: "pika-flex", label: "Fast · Pika H3 Flex · INT8 + Ref2VA LoRA · 6 步 lcm（官方 sigmas）", short: "Pika Flex",
      weights: "int8", lora: "minimaxh3/pika_h3_flex_ref2va_comfy_bf16.safetensors", steps: 6, sampler: "lcm", sigmas,
    });
    // Native 480p and 768p: no pixel floor, unlike lightx2v's 768p LoRAs.
    expect(minMpFor({ workflows: { ...DEFAULT_WORKFLOWS, vid_fast: "pika-flex" } }, "text", "fast")).toBe(0);
    expect(segmentWorkflowName({ workflows: { ...DEFAULT_WORKFLOWS, vid_fast_ref: "pika-flex" } }, "ref", "fast")).toBe("H3 · 参考生视频 · Fast · Pika Flex");
  });
  it("H3 Fast · Turbo (the former Turbo tier, 2026-10-26): lightx2v's latest 8-step LoRA v1.1 768p, euler as its authors sample it", () => {
    const v11 = { vid_fast: "fl2v", vid_fast_frames: "fl2v", vid_fast_ref: "ref2v" } as const;
    const kitchen = "comfy kitchen attention";
    for (const k of ["vid_fast", "vid_fast_frames", "vid_fast_ref"] as const) {
      const lora = `minimaxh3/minimax_h3_${v11[k]}_turbo_8step_v1.1_768p_comfyui_bf16.safetensors`;
      // FL2V was distilled at video shift 6; REF2V keeps the model's own 12/3 (LightX2V configs).
      const shift = k === "vid_fast_ref" ? undefined : { video: 6, audio: 3 };
      const tag = k === "vid_fast_ref" ? "REF2V" : "FL2V";
      expect(id(k, "turbo-v11-kitchen")).toEqual({
        id: "turbo-v11-kitchen", label: `Fast · Turbo · INT8 + ${tag} 8 步 LoRA v1.1 768p · comfy kitchen attention · euler`, short: "Turbo 8 步",
        weights: "int8", lora, steps: 8, sampler: "euler", attention: kitchen, minMp: 0.6, ...(shift ? { shift } : {}),
      });
      expect(id(k, "turbo-v11-w6a8")).toEqual({
        ...id(k, "turbo-v11-kitchen"), id: "turbo-v11-w6a8", weights: "w6a8", short: "Turbo 8 步 W6A8",
        label: `Fast · Turbo · W6A8 + ${tag} 8 步 LoRA v1.1 768p · comfy kitchen attention · euler（省显存）`,
      });
    }
    // 引用 also offers REF2V 8-step v1.0 768p (users found the 2026-10-20 REF2V v1.1 blurrier): 8 steps euler at 12/3, ≤ 768p.
    expect(id("vid_fast_ref", "turbo-v10")).toEqual({
      ...id("vid_fast_ref", "turbo-v11-kitchen"), id: "turbo-v10", lora: "minimaxh3/minimax_h3_ref2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors",
      short: "Turbo 8 步 v1.0", label: "Fast · Turbo · INT8 + REF2V 8 步 LoRA v1.0 768p · comfy kitchen attention · euler",
    });
    expect(segmentWorkflowName({ workflows: { ...DEFAULT_WORKFLOWS, vid_fast: "turbo-v11-kitchen" } }, "text", "fast")).toBe("H3 · 文生视频 · Fast · Turbo 8 步");
  });
  it("H3 Fast · PRISM (引用 only): Singularity × 10Eros-Max, loaded as its Director workflow does (sol-attn + kitchen, 8 steps euler, shift 10/3)", () => {
    // Like Singularity it lost the reference's red raincoat in 引用 (2026-10-26, 8288, the 2026-10-22 benchmark inputs).
    expect(id("vid_fast_ref", "fast-prism")).toEqual({
      id: "fast-prism", label: "Fast · Singularity × 10Eros-Max PRISM · INT8 · sol-attn + comfy kitchen attention · 8 步 euler（实验：可能丢参考图服装）", short: "PRISM",
      unet: "minimaxh3/Minimax-h3_Singularity_x_10Eros-Max_PRISM_int8.safetensors", sparse: { method: "sol-attn", tau: 1.3, start: 0.2, end: 1 },
      attention: "comfy kitchen attention", steps: 8, sampler: "euler", shift: { video: 10, audio: 3 },
    });
  });
  it("768p models (lightx2v's 768p LoRAs) need at least 0.6 MP; the rest take any size", () => {
    const at768 = ["turbo-v11-kitchen", "turbo-v11-w6a8", "turbo-v10", "turbo-hybrid-orion"];
    for (const k of ["vid_fast", "vid_fast_frames", "vid_fast_ref"] as const) {
      for (const r of RECIPES[k]) expect([r.id, r.minMp]).toEqual([r.id, at768.includes(r.id) ? 0.6 : undefined]);
    }
    for (const r of RECIPES.vid_text) expect(r.minMp).toBeUndefined();
    const c = (vid_fast_ref: string) => ({ workflows: { ...DEFAULT_WORKFLOWS, vid_fast_ref } });
    expect(minMpFor(c("turbo-v11-kitchen"), "ref", "fast")).toBe(0.6);
    expect(minMpFor(c("turbo-v11-kitchen"), "ref", "standard")).toBe(0);
    expect(minMpFor(c("turbo-v11-kitchen"), "text", "fast")).toBe(0);
    expect(minMpFor(c("fast-omni"), "ref", "fast")).toBe(0);
    // What the editor and the queue say about a size below that; nothing when it fits.
    expect(resFloorIssue(c("turbo-v11-kitchen"), "ref", "fast", "480P")).toBe("「Turbo 8 步」是 768p 模型，分辨率需不低于 0.6MP（建议 720P）");
    expect(resFloorIssue(c("turbo-v11-kitchen"), "ref", "fast", "0.59MP")).not.toBeNull();
    expect(resFloorIssue(c("turbo-v11-kitchen"), "ref", "fast", "0.60MP")).toBeNull();
    expect(resFloorIssue(c("turbo-v11-kitchen"), "ref", "fast", "720P")).toBeNull();
    expect(resFloorIssue(c("fast-omni"), "ref", "fast", "360P")).toBeNull();
  });
});
