import { describe, expect, it } from "vitest";
import * as repo from "@/lib/repo";
import { DEFAULT_WORKFLOWS } from "@/lib/recipes";
import { useTempDataDir } from "@/test/env";
import { call, userCookie } from "@/test/routes";
import * as state from "../state/route";
import * as configs from "./configs/route";
import * as config from "./configs/[owner]/route";
import * as platform from "./platform/route";
import * as testComfy from "./platform/test-comfy/route";

useTempDataDir();
const qwen = { id: "m1", name: "Qwen3-Max", provider: "阿里云百炼", endpoint: "https://x/v1", key: "sk-abcdef8f2a" };

describe("admin · configs", () => {
  it("lists the template, the factory config and every user's config, keys masked", async () => {
    repo.saveConfig("template", { ...repo.templateConfig(), models: [qwen], rwModel: "Qwen3-Max" });
    const { user: su } = userCookie("su@x.cn");
    const r = await call(configs.GET, { method: "GET" });
    expect(r.status).toBe(200);
    expect(r.body.template.models[0].key).toBe("••••8f2a");
    expect(r.body.factory.workflows).toEqual(DEFAULT_WORKFLOWS);
    expect(r.body.platform.comfyUrl).toMatch(/^http/);
    const row = r.body.users.find((u: { user: { id: string } }) => u.user.id === su.id);
    expect(row.config.models[0].key).toBe("••••8f2a");
    expect(row.user).not.toHaveProperty("passwordHash");
  });

  it("saves the template or one user's config; that user's workbench uses it at once", async () => {
    const { user: su, cookie } = userCookie("su@x.cn");
    const t = await call(config.PUT, { method: "PUT", params: { owner: "template" }, body: { ...repo.templateConfig(), defDur: 10 } });
    expect(t.status).toBe(200);
    expect(repo.templateConfig().defDur).toBe(10);
    const body = { ...repo.userConfig(su.id), workflows: { ...DEFAULT_WORKFLOWS, img_t2i_qwen: "qwen-12" }, features: { ...repo.userConfig(su.id).features, krea: true } };
    const u = await call(config.PUT, { method: "PUT", params: { owner: su.id }, body });
    expect(u.status).toBe(200);
    expect(u.body.config.workflows.img_t2i_qwen).toBe("qwen-12");
    const s = await call(state.GET, { method: "GET", cookie });
    expect(s.body.config).toMatchObject({ workflows: { img_t2i_qwen: "qwen-12" }, features: { krea: true } });
    expect(s.body).not.toHaveProperty("settings");
    expect((await call(config.PUT, { method: "PUT", params: { owner: "us_nobody" }, body })).status).toBe(404);
    expect((await call(config.PUT, { method: "PUT", params: { owner: "template" }, body: { ...body, defDur: 99 } })).status).toBe(400);
  });

  it("is for admins only", async () => {
    const { cookie } = userCookie("su@x.cn");
    expect((await call(configs.GET, { method: "GET", cookie })).status).toBe(403);
    expect((await call(config.PUT, { method: "PUT", params: { owner: "template" }, body: repo.templateConfig(), cookie })).status).toBe(403);
    expect((await call(platform.PUT, { method: "PUT", body: { comfyUrl: "http://evil:1" }, cookie })).status).toBe(403);
    expect((await call(testComfy.POST, { body: { url: "http://127.0.0.1:9" }, cookie })).status).toBe(403);
  });
});

describe("admin · platform", () => {
  it("one ComfyUI address for everyone", async () => {
    expect((await call(platform.PUT, { method: "PUT", body: { comfyUrl: "not a url" } })).status).toBe(400);
    const r = await call(platform.PUT, { method: "PUT", body: { comfyUrl: "http://100.64.0.16:8188" } });
    expect(r.body.platform).toEqual({ comfyUrl: "http://100.64.0.16:8188" });
    const { cookie } = userCookie("su@x.cn");
    expect((await call(state.GET, { method: "GET", cookie })).body.comfy.url).toBe("http://100.64.0.16:8188");
  });
});
