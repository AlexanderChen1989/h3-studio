import { describe, expect, it } from "vitest";
import * as repo from "@/lib/repo";
import { DEFAULT_WORKFLOWS } from "@/lib/recipes";
import { useTempDataDir } from "@/test/env";
import { call, userCookie } from "@/test/routes";
import * as state from "../state/route";
import * as configs from "./configs/route";
import * as config from "./configs/[owner]/route";
import * as testComfy from "./test-comfy/route";
import * as usage from "./usage/route";
import * as me from "../auth/me/route";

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
    expect(r.body).not.toHaveProperty("platform");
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
    expect((await call(testComfy.POST, { body: { url: "http://127.0.0.1:9" }, cookie })).status).toBe(403);
  });
});

describe("admin · each user's ComfyUI", () => {
  it("is part of the user's config; the workbench shows the user's own server", async () => {
    const { user: su, cookie } = userCookie("su@x.cn");
    const body = { ...repo.userConfig(su.id), comfyUrl: "http://100.64.0.16:8288" };
    expect((await call(config.PUT, { method: "PUT", params: { owner: su.id }, body: { ...body, comfyUrl: "not a url" } })).status).toBe(400);
    expect((await call(config.PUT, { method: "PUT", params: { owner: su.id }, body })).status).toBe(200);
    expect((await call(state.GET, { method: "GET", cookie })).body.comfy.url).toBe("http://100.64.0.16:8288");
    expect((await call(state.GET, { method: "GET" })).body.comfy.url).toBe(repo.templateConfig().comfyUrl);
  });
});

describe("admin · usage (用量统计)", () => {
  it("this month: totals, per user (tasks and failures from their jobs), and video seconds for each of the last 14 days", async () => {
    const { withAuth } = await import("@/lib/auth/context");
    const { user: su, cookie } = userCookie("su@x.cn");
    const { user: chen } = userCookie("chen@x.cn");
    const now = Date.now();
    repo.recordUsage({ userId: su.id, jobId: "j1", kind: "video", amount: 8, at: now });
    repo.recordUsage({ userId: su.id, jobId: "j2", kind: "image", amount: 1, at: now });
    repo.recordUsage({ userId: chen.id, jobId: "j3", kind: "video", amount: 5, at: now });
    repo.recordUsage({ userId: "us_deleted", jobId: "j4", kind: "video", amount: 2, at: now }); // an account deleted since
    const job = (status: "success" | "error" | "cancelled") => withAuth({ user: su, token: "t" }, () => repo.createJob({ kind: "image", targetId: "x", promptId: `p${Math.random()}`, status, samplerNode: null, workflowName: "w", label: "l", whereLabel: "w", remoteInputs: [], meta: {} }));
    job("success"); job("error"); job("cancelled");
    const r = await call(usage.GET, { method: "GET" });
    expect(r.status).toBe(200);
    expect(r.body.totals).toMatchObject({ videoSec: 15, images: 1, tasks: 2, failed: 1 }); // the month's totals, chart and cards agree
    const row = r.body.users.find((x: { user: { id: string } }) => x.user.id === su.id);
    expect(row).toMatchObject({ videoSec: 8, images: 1, tasks: 2, failed: 1 });
    expect(r.body.daily).toHaveLength(14);
    expect(r.body.daily.at(-1)).toMatchObject({ videoSec: 15 }); // today, everyone
    expect(r.body.daily.slice(0, -1).every((d: { videoSec: number }) => d.videoSec === 0)).toBe(true);
    expect(r.body.daily.at(-1).day).toMatch(/^\d{1,2}\/\d{1,2}$/);
    expect((await call(usage.GET, { method: "GET", cookie })).status).toBe(403);
    // The user sees their own month in the avatar menu.
    expect((await call(state.GET, { method: "GET", cookie })).body.usage).toEqual({ videoSec: 8, images: 1 });
    expect((await call(me.GET, { method: "GET", cookie })).body.usage).toEqual({ videoSec: 8, images: 1 });
  });
});
