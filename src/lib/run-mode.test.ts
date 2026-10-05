import { describe, expect, it } from "vitest";
import { CAPS, DEFAULT_FEATURES, DEFAULT_WORKFLOWS, FEATS, featureOn, mergeRunMode, recipeFor, RECIPES } from "./run-mode";

describe("run mode", () => {
  it("every capability defaults to a real recipe in both modes", () => {
    for (const c of CAPS) for (const m of ["dev", "prod"] as const) expect(RECIPES[c.k].map((r) => r.id)).toContain(DEFAULT_WORKFLOWS[c.k][m]);
    expect(FEATS.map((f) => f.k)).toEqual(["queue", "rewrite", "krea", "wfHint", "comfyStatus"]);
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
});
