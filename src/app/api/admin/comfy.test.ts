import { beforeEach, describe, expect, it, vi } from "vitest";
import { setComfyClientFactory } from "@/lib/comfy/client";
import { resetTrackerForTests } from "@/lib/comfy/tracker";
import * as repo from "@/lib/repo";
import { useTempDataDir } from "@/test/env";
import { FakeComfy } from "@/test/fake-comfy";
import { call, userCookie } from "@/test/routes";
import * as comfy from "./comfy/route";
import * as free from "./comfy/free/route";

useTempDataDir();
const GiB = 2 ** 30;
let a: FakeComfy, b: FakeComfy;
beforeEach(() => {
  a = new FakeComfy("http://10.0.0.5:8188");
  b = new FakeComfy("http://10.0.0.7:8288");
  setComfyClientFactory((url) => (url === b.base ? b : a).asClient());
  resetTrackerForTests();
  vi.stubEnv("H3V_DISABLE_TRACKER", "1");
  repo.saveConfig("template", { ...repo.templateConfig(), comfyUrl: a.base });
});

describe("admin · ComfyUI 服务", () => {
  it("lists each ComfyUI the configs use, with whose configs use it, its RAM / VRAM / queue and our active jobs there", async () => {
    const { user: su } = userCookie("su@x.cn");
    const { user: lin } = userCookie("lin@x.cn");
    repo.userConfig(su.id);
    repo.saveConfig(lin.id, { ...repo.userConfig(lin.id), comfyUrl: b.base });
    a.running = ["x"];
    a.stats.ramFree = 20 * GiB;
    b.online = false;
    const r = await call(comfy.GET, { method: "GET" });
    expect(r.status).toBe(200);
    expect(r.body.servers.map((s: { url: string }) => s.url)).toEqual([a.base, b.base]);
    const [onA, onB] = r.body.servers;
    expect(onA).toMatchObject({
      url: a.base, online: true,
      users: expect.arrayContaining([{ id: "template", name: "默认模板" }, { id: su.id, name: "su" }]),
      stats: { ramTotal: 85 * GiB, ramFree: 20 * GiB, vramTotal: 32 * GiB, vramFree: 30 * GiB, running: 1, pending: 0 },
    });
    expect(onB).toMatchObject({ url: b.base, online: false, users: [{ id: lin.id, name: "lin" }] });
    expect(onB.stats).toBeUndefined();
  });

  it("lists the latest segment jobs with the machine's peak RAM while each ran (those without a record left out)", async () => {
    const { user: su } = userCookie("su@x.cn");
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "standard", durationSec: 15 });
    const job = (promptId: string, meta: object) => repo.createJob({
      kind: "segment", targetId: s.id, promptId, status: "success", samplerNode: "sample", workflowName: "H3 · 参考生视频 · Turbo · INT8 · kitchen",
      label: "01 片段 1", whereLabel: v.name, remoteInputs: [], meta: { genDims: "1280×720", durationSec: 15, mode: "ref", model: "turbo", ...meta }, comfyUrl: `${a.base}/`,
    });
    const { withAuth } = await import("@/lib/auth/context");
    const j = withAuth({ user: su, token: "t" }, () => job("p1", { mem: { total: 85 * GiB, minFree: 5 * GiB } }));
    job("p2", {});
    const r = await call(comfy.GET, { method: "GET" });
    expect(r.body.jobs).toEqual([{
      id: j.id, at: j.createdAt, user: "su", workflowName: "H3 · 参考生视频 · Turbo · INT8 · kitchen", label: "01 片段 1", whereLabel: "雨夜",
      genDims: "1280×720", durationSec: 15, status: "success", server: a.base, peakUsed: 80 * GiB, total: 85 * GiB,
    }]);
  });

  it("释放内存 asks that ComfyUI to free its memory and records who did it", async () => {
    const r = await call(free.POST, { body: { url: `${a.base}/` } });
    expect(r.status).toBe(200);
    expect(a.calls.some((c) => c.method === "free")).toBe(true);
    expect(r.body.lastFree.reason).toBe("管理员手动释放");
    expect(repo.listLog("setting")[0]).toMatchObject({ action: "释放 ComfyUI 内存", detail: a.base });
    const listed = (await call(comfy.GET, { method: "GET" })).body.servers[0];
    expect(listed.lastFree.reason).toBe("管理员手动释放");
  });

  it("only for a ComfyUI the platform uses, and says so when it does not answer", async () => {
    expect((await call(free.POST, { body: { url: "http://169.254.169.254" } })).status).toBe(400);
    a.online = false;
    const r = await call(free.POST, { body: { url: a.base } });
    expect(r.status).toBe(502);
    expect(r.body.error).toMatch(/ComfyUI 没有响应/);
  });

  it("is for admins only", async () => {
    const { cookie } = userCookie("su@x.cn");
    expect((await call(comfy.GET, { method: "GET", cookie })).status).toBe(403);
    expect((await call(free.POST, { body: { url: a.base }, cookie })).status).toBe(403);
  });
});
