import { afterEach, describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { getClientId, getSettings, maskSettings, saveSettings } from "./settings";

useTempDataDir();
afterEach(() => { delete process.env.LLM_BASE_URL; delete process.env.LLM_MODEL; delete process.env.LLM_API_KEY; });

describe("settings", () => {
  it("returns defaults", () => {
    const s = getSettings();
    expect(s.defRatio).toBe("16:9");
    expect(s.defRes).toBe("720P");
    expect(s.defVideoModel).toBe("turbo");
    expect(s.comfyUrl).toMatch(/^http/);
    expect(s.models).toEqual([]);
  });
  it("seeds one model from env on first load", () => {
    process.env.LLM_BASE_URL = "https://api.deepseek.com"; process.env.LLM_MODEL = "deepseek-chat"; process.env.LLM_API_KEY = "sk-1234567890";
    const s = getSettings();
    expect(s.models).toHaveLength(1);
    expect(s.rwModel).toBe("deepseek-chat");
  });
  it("masks keys and keeps the stored key when a masked key is saved back", () => {
    saveSettings({ ...getSettings(), models: [{ id: "m1", name: "Qwen3-Max", provider: "阿里云百炼", endpoint: "https://x/v1", key: "sk-abcdef8f2a" }], rwModel: "Qwen3-Max" });
    const masked = maskSettings(getSettings());
    expect(masked.models[0].key).toBe("••••8f2a");
    saveSettings({ ...masked, ttsSpeed: 1.2 });
    const s = getSettings();
    expect(s.models[0].key).toBe("sk-abcdef8f2a");
    expect(s.ttsSpeed).toBe(1.2);
  });
  it("maps defaults saved under the old 768P/2K scheme to 720P", async () => {
    const { getDb } = await import("../db");
    const { settings } = await import("../db/schema");
    getDb().insert(settings).values({ key: "app", value: { defRes: "768P", defRatio: "9:16" } }).run();
    expect(getSettings()).toMatchObject({ defRes: "720P", defRatio: "9:16" });
  });
  it("keeps a stable ComfyUI client id", () => {
    expect(getClientId()).toMatch(/^h3v-/);
    expect(getClientId()).toBe(getClientId());
  });
});
