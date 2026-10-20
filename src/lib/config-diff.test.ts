import { describe, expect, it } from "vitest";
import { configDiff, CONFIG_SECTIONS } from "./config-diff";
import { DEFAULT_FEATURES, DEFAULT_WORKFLOWS } from "./recipes";
import type { UserConfig } from "./types";

const base: UserConfig = {
  workflows: { ...DEFAULT_WORKFLOWS }, features: { ...DEFAULT_FEATURES },
  defRatio: "16:9", defRes: "720P", defMode: "text", defDur: 5, defVideoModel: "fast", rwModel: "", autoUseRw: true, ttsSpeed: 1, models: [], comfyUrl: "http://100.64.0.16:8188",
};

describe("configDiff", () => {
  it("names the 配置管理 sections in which a config differs from the template (design diffSecs)", () => {
    expect(CONFIG_SECTIONS.map((s) => s.l)).toEqual(["工作流", "功能开关", "模型管理", "ComfyUI", "默认值"]);
    expect(configDiff(base, structuredClone(base))).toEqual([]);
    const c = { ...base, workflows: { ...base.workflows, vid_fast: "fast-fused" }, ttsSpeed: 1.2, rwModel: "x", comfyUrl: "http://100.64.0.16:8288" };
    expect(configDiff(c, base).map((s) => s.k)).toEqual(["workflows", "models", "comfy", "defaults"]);
  });
  it("ignores the order keys happen to be stored in", () => {
    const shuffled = { ...base, workflows: Object.fromEntries(Object.entries(base.workflows).reverse()) as UserConfig["workflows"] };
    expect(configDiff(shuffled, base)).toEqual([]);
  });
});
