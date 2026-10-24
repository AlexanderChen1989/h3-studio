import { afterEach, describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { withAuth } from "../auth/context";
import { DEFAULT_FEATURES, DEFAULT_WORKFLOWS } from "../recipes";
import * as repo from "./index";

useTempDataDir();
const comfyEnv = process.env.COMFY_URL;
afterEach(() => {
  delete process.env.LLM_BASE_URL; delete process.env.LLM_MODEL; delete process.env.LLM_API_KEY;
  if (comfyEnv === undefined) delete process.env.COMFY_URL; // assigning undefined would store the string "undefined"
  else process.env.COMFY_URL = comfyEnv;
});
const user = (email: string) => repo.createUser({ name: email, email, role: "user", status: "active" });
const qwen = { id: "m1", name: "Qwen3-Max", provider: "阿里云百炼", endpoint: "https://x/v1", key: "sk-abcdef8f2a" };

describe("per-user configs", () => {
  it("each config has its own ComfyUI: the factory one is COMFY_URL; a user copies the template's and may get another", () => {
    process.env.COMFY_URL = "http://10.0.0.5:8188";
    expect(repo.templateConfig().comfyUrl).toBe("http://10.0.0.5:8188");
    const a = user("a@x.cn");
    expect(repo.userConfig(a.id).comfyUrl).toBe("http://10.0.0.5:8188");
    repo.saveConfig(a.id, { ...repo.userConfig(a.id), comfyUrl: "http://100.64.0.16:8288" });
    expect(repo.userConfig(a.id).comfyUrl).toBe("http://100.64.0.16:8288");
    expect(repo.templateConfig().comfyUrl).toBe("http://10.0.0.5:8188");
    expect(() => repo.saveConfig(a.id, { ...repo.userConfig(a.id), comfyUrl: "not a url" })).toThrow("ComfyUI 地址无效");
  });

  it("lists every ComfyUI the configs name, however the address was typed, with whose configs name it", () => {
    process.env.COMFY_URL = "http://10.0.0.5:8188";
    const a = user("a@x.cn"), b = user("b@x.cn");
    repo.userConfig(a.id);
    repo.saveConfig(b.id, { ...repo.userConfig(b.id), comfyUrl: "http://100.64.0.16:8288/" });
    expect(repo.comfyUsers()).toEqual(new Map([["http://10.0.0.5:8188", ["template", a.id]], ["http://100.64.0.16:8288", [b.id]]]));
  });

  it("the template starts from the factory config, with the env model seeded once", () => {
    process.env.LLM_BASE_URL = "https://api.deepseek.com"; process.env.LLM_MODEL = "deepseek-chat"; process.env.LLM_API_KEY = "sk-1234567890";
    const t = repo.templateConfig();
    expect(t).toMatchObject({ workflows: DEFAULT_WORKFLOWS, features: DEFAULT_FEATURES, defRatio: "16:9", defRes: "720P", defVideoModel: "fast", rwModel: "deepseek-chat", autoUseRw: true });
    expect(t.models).toEqual([{ id: "m_env", name: "deepseek-chat", provider: "OpenAI 兼容", endpoint: "https://api.deepseek.com", key: "sk-1234567890" }]);
    expect(t).not.toHaveProperty("runMode");
    delete process.env.LLM_MODEL;
    expect(repo.templateConfig().models).toHaveLength(1); // stored, not re-derived
  });

  it("a user's config is a copy of the template made on first use; a later template change leaves it alone", () => {
    const a = user("a@x.cn");
    repo.saveConfig("template", { ...repo.templateConfig(), defDur: 8 });
    expect(repo.userConfig(a.id).defDur).toBe(8);
    repo.saveConfig("template", { ...repo.templateConfig(), defDur: 10 });
    expect(repo.userConfig(a.id).defDur).toBe(8);
    expect(repo.userConfig(user("b@x.cn").id).defDur).toBe(10);
  });

  it("the workbench reads the signed-in user's config, and the template outside a request", () => {
    const a = user("a@x.cn");
    repo.saveConfig(a.id, { ...repo.userConfig(a.id), workflows: { ...DEFAULT_WORKFLOWS, img_t2i_qwen: "qwen-12" } });
    expect(withAuth({ user: a, token: "t" }, () => repo.currentConfig()).workflows.img_t2i_qwen).toBe("qwen-12");
    expect(repo.currentConfig().workflows.img_t2i_qwen).toBe("qwen-25");
  });

  it("masks keys; a masked key saved back keeps the stored one, also for a model taken over from the template", () => {
    const a = user("a@x.cn");
    repo.saveConfig("template", { ...repo.templateConfig(), models: [qwen], rwModel: "Qwen3-Max" });
    const masked = repo.maskConfig(repo.templateConfig());
    expect(masked.models[0].key).toBe("••••8f2a");
    repo.saveConfig("template", { ...masked, autoUseRw: false });
    expect(repo.templateConfig()).toMatchObject({ autoUseRw: false, models: [qwen] });
    repo.saveConfig(a.id, { ...repo.userConfig(a.id), models: [], rwModel: "" });
    repo.saveConfig(a.id, { ...repo.maskConfig(repo.userConfig(a.id)), models: masked.models, rwModel: "Qwen3-Max" }); // 重置为模板
    expect(repo.userConfig(a.id).models).toEqual([qwen]);
  });

  it("keeps the rewrite model pointing at a configured model", () => {
    repo.saveConfig("template", { ...repo.templateConfig(), models: [qwen], rwModel: "gone" });
    expect(repo.templateConfig().rwModel).toBe("Qwen3-Max");
    repo.saveConfig("template", { ...repo.templateConfig(), models: [], rwModel: "Qwen3-Max" });
    expect(repo.templateConfig().rwModel).toBe("");
  });

  it("normalises stored values and rejects invalid input", async () => {
    const { getDb } = await import("../db");
    const { userConfigs } = await import("../db/schema");
    const a = user("a@x.cn");
    getDb().insert(userConfigs).values({ owner: a.id, value: { defRes: "768P", defRatio: "9:16", workflows: { voice_design: "gone" } }, updatedAt: 0 }).run();
    expect(repo.userConfig(a.id)).toMatchObject({ defRes: "720P", defRatio: "9:16", workflows: { voice_design: DEFAULT_WORKFLOWS.voice_design }, features: DEFAULT_FEATURES });
    expect(() => repo.saveConfig("template", { ...repo.templateConfig(), defDur: 99 })).toThrow();
    expect(() => repo.saveConfig("template", { ...repo.templateConfig(), defDur: 1 })).toThrow();
    expect(repo.saveConfig("template", { ...repo.templateConfig(), defDur: 2 }).defDur).toBe(2);
    expect(() => repo.saveConfig("template", { ...repo.templateConfig(), workflows: { ...DEFAULT_WORKFLOWS, voice_design: "gone" } })).toThrow();
  });
});
