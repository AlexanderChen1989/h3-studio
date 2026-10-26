import { describe, expect, it } from "vitest";
import * as repo from "@/lib/repo";
import { useTempDataDir } from "@/test/env";
import { call, userCookie } from "@/test/routes";
import * as mine from "../quota-requests/route";
import * as state from "../state/route";
import * as log from "./log/route";
import * as decide from "./quota-requests/[id]/route";
import * as list from "./quota-requests/route";

useTempDataDir();
const userLog = async () => (await call(log.GET, { method: "GET", url: "http://x/api/admin/log?type=user" })).body.entries.map((e: { action: string; detail: string }) => `${e.action} · ${e.detail}`);

describe("申请额度 (2026-10-26)", () => {
  it("a user asks once at a time, with a note; the request shows in their state", async () => {
    const { user, cookie } = userCookie("su@x.cn");
    expect((await call(state.GET, { method: "GET", cookie })).body.quotaRequest).toBeNull();
    const r = await call(mine.POST, { body: { note: " 预告片还差 3 个片段 " }, cookie });
    expect(r.status).toBe(200);
    expect(r.body.request).toMatchObject({ userId: user.id, note: "预告片还差 3 个片段", status: "pending", granted: null });
    const again = await call(mine.POST, { body: {}, cookie });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("已有待处理的申请，请等管理员处理");
    expect((await call(state.GET, { method: "GET", cookie })).body.quotaRequest).toMatchObject({ id: r.body.request.id, status: "pending" });
  });

  it("an admin approves with a new quota: the quota changes at once, it is logged, and the user may ask again", async () => {
    const { user, cookie } = userCookie("su@x.cn");
    repo.recordUsage({ userId: user.id, jobId: "j", kind: "video", amount: 280 });
    const id = (await call(mine.POST, { body: {}, cookie })).body.request.id;
    const l = (await call(list.GET, { method: "GET" })).body.requests;
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ id, status: "pending", user: { id: user.id, name: "su", quotaVideoSec: 300 }, usedVideoSec: 280, decidedByName: null });
    const ok = await call(decide.POST, { params: { id }, body: { action: "approve", quotaVideoSec: 420 } });
    expect(ok.status).toBe(200);
    expect(ok.body.request).toMatchObject({ status: "approved", granted: 420 });
    expect(repo.getUser(user.id)!.quotaVideoSec).toBe(420);
    expect((await call(state.GET, { method: "GET", cookie })).body.quotaRequest).toMatchObject({ id, status: "approved", granted: 420 });
    expect((await call(decide.POST, { params: { id }, body: { action: "reject" } })).status).toBe(409);
    expect(await userLog()).toContain("批准额度申请 · su · 视频 300 → 420 秒");
    expect((await call(list.GET, { method: "GET" })).body.requests[0]).toMatchObject({ decidedByName: "测试管理员" });
    expect((await call(mine.POST, { body: {}, cookie })).status).toBe(200);
  });

  it("a rejection keeps the quota and is logged", async () => {
    const { user, cookie } = userCookie("su@x.cn");
    const id = (await call(mine.POST, { body: {}, cookie })).body.request.id;
    expect((await call(decide.POST, { params: { id }, body: { action: "reject" } })).body.request).toMatchObject({ status: "rejected", granted: null });
    expect(repo.getUser(user.id)!.quotaVideoSec).toBe(300);
    expect(await userLog()).toContain("拒绝额度申请 · su");
    expect((await call(decide.POST, { params: { id }, body: { action: "approve", quotaVideoSec: -1 } })).status).toBe(400);
  });

  it("only admins list or decide; an unknown request is 404", async () => {
    const { cookie } = userCookie("su@x.cn");
    const id = (await call(mine.POST, { body: {}, cookie })).body.request.id;
    expect((await call(list.GET, { method: "GET", cookie })).status).toBe(403);
    expect((await call(decide.POST, { params: { id }, body: { action: "reject" }, cookie })).status).toBe(403);
    expect((await call(decide.POST, { params: { id: "qr_nope" }, body: { action: "reject" } })).status).toBe(404);
    expect((await call(mine.POST, { body: {}, cookie: "" })).status).toBe(401);
  });
});
