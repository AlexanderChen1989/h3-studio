import { describe, expect, it } from "vitest";
import { withAuth } from "@/lib/auth/context";
import { hashPassword } from "@/lib/auth/password";
import { resetLoginThrottle } from "@/lib/auth/throttle";
import * as repo from "@/lib/repo";
import { useTempDataDir } from "@/test/env";
import { call, userCookie } from "@/test/routes";
import * as invite from "../auth/invite/[token]/route";
import * as login from "../auth/login/route";
import * as state from "../state/route";
import * as config from "./configs/[owner]/route";
import * as log from "./log/route";
import * as userInvite from "./users/[id]/invite/route";
import * as userPassword from "./users/[id]/password/route";
import * as user from "./users/[id]/route";
import * as users from "./users/route";

useTempDataDir();
const anon = { cookie: "" };
const admin = () => repo.getUserByEmail("test-admin@h3v.local")!;
const newUser = (method: "link" | "pwd", over: Record<string, unknown> = {}) =>
  call(users.POST, { body: { name: "周宁", email: "Zhou@X.cn", role: "user", quotaVideoSec: 300, quotaImages: 200, method, ...over } });
const token = (url: string) => url.replace("/invite/", "");
const actions = async (type = "all") => (await call(log.GET, { method: "GET", url: `http://x/api/admin/log?type=${type}` })).body.entries.map((e: { action: string; detail: string }) => `${e.action} · ${e.detail}`);

describe("admin · users", () => {
  it("an invite link makes an invited account without a password; the link sets one, once, and signs in", async () => {
    const r = await newUser("link");
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ name: "周宁", email: "zhou@x.cn", role: "user", status: "invited" });
    expect(r.body.inviteUrl).toMatch(/^\/invite\/[A-Za-z0-9_-]{43}$/);
    expect(repo.userConfig(r.body.user.id)).toEqual(repo.templateConfig()); // copied when the account is made
    expect((await call(login.POST, { body: { email: "zhou@x.cn", password: "" }, ...anon })).status).toBe(401);
    const t = token(r.body.inviteUrl);
    expect((await call(invite.GET, { method: "GET", params: { token: t }, ...anon })).body).toEqual({ name: "周宁", email: "zhou@x.cn" });
    expect((await call(invite.POST, { params: { token: t }, body: { password: "short" }, ...anon })).status).toBe(400);
    const ok = await call(invite.POST, { params: { token: t }, body: { password: "zhou-pass-1" }, ...anon });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toMatch(/h3v_session=[^;]+/);
    expect(repo.getUser(r.body.user.id)).toMatchObject({ status: "active", mustChangePassword: false });
    expect((await call(invite.POST, { params: { token: t }, body: { password: "zhou-pass-2" }, ...anon })).status).toBe(404);
    expect((await call(invite.GET, { method: "GET", params: { token: "nope" }, ...anon })).body.error).toBe("邀请链接无效或已过期");
    expect(await actions("user")).toEqual(["接受邀请 · 周宁", "邀请用户 · 周宁 · 普通用户"]);
  });

  it("a directly created account gets a temporary password that must be changed at first login", async () => {
    const r = await newUser("pwd", { role: "admin", quotaVideoSec: 600, quotaImages: 400 });
    expect(r.body.user).toMatchObject({ status: "active", role: "admin", mustChangePassword: true, quotaVideoSec: 600, quotaImages: 400 });
    expect(r.body.tempPassword).toMatch(/^[A-Za-z2-9]{10}$/);
    const s = await call(login.POST, { body: { email: "zhou@x.cn", password: r.body.tempPassword }, ...anon });
    expect(s.status).toBe(200);
    const cookie = s.headers.get("set-cookie")!.split(";")[0];
    expect((await call(state.GET, { method: "GET", cookie })).body.code).toBe("must_change_password");
    expect((await newUser("pwd")).body.error).toBe("该邮箱已存在");
    expect((await newUser("pwd", { email: "bad" })).status).toBe(400);
    expect(await actions()).toContain("新建用户 · 周宁 · 管理员");
  });

  it("two creates with one email at the same moment: one account, the other is told it exists", async () => {
    const rs = await Promise.all([newUser("pwd"), newUser("pwd")]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("lists everyone with this month's usage and how far their config is from the template", async () => {
    const { user: su } = userCookie("su@x.cn");
    repo.recordUsage({ userId: su.id, jobId: "j", kind: "video", amount: 8 });
    repo.saveConfig(su.id, { ...repo.userConfig(su.id), defDur: 10 });
    const r = await call(users.GET, { method: "GET" });
    expect(r.body.users.find((x: { user: { id: string } }) => x.user.id === su.id)).toMatchObject({ usage: { videoSec: 8, images: 0 }, configDiff: 1 });
    expect((await call(users.GET, { method: "GET", cookie: userCookie("chen@x.cn").cookie })).status).toBe(403);
  });

  it("role, status and quota: changed by another admin, logged; disabling ends the sessions", async () => {
    const { user: su, cookie } = userCookie("su@x.cn");
    const patch = (id: string, body: Record<string, unknown>) => call(user.PATCH, { method: "PATCH", params: { id }, body });
    expect((await patch(su.id, { role: "admin" })).body.user.role).toBe("admin");
    expect((await patch(su.id, { quotaVideoSec: 600 })).body.user.quotaVideoSec).toBe(600);
    expect((await patch(su.id, { status: "disabled" })).body.user.status).toBe("disabled");
    expect((await call(state.GET, { method: "GET", cookie })).status).toBe(401);
    expect((await patch(su.id, { status: "active" })).body.user.status).toBe("active");
    expect((await patch(admin().id, { role: "user" })).body.error).toBe("不能修改自己的角色");
    expect((await patch(admin().id, { status: "disabled" })).body.error).toBe("不能禁用自己");
    expect((await patch("us_nobody", { quotaImages: 1 })).status).toBe(404);
    expect(await actions("user")).toEqual(["启用用户 · su", "禁用用户 · su", "调整额度 · su · 视频 300 → 600 秒", "修改角色 · su · 普通用户 → 管理员"]);
  });

  it("an invited account cannot be switched on by hand: it waits for its invite", async () => {
    const r = await newUser("link");
    expect((await call(user.PATCH, { method: "PATCH", params: { id: r.body.user.id }, body: { status: "active" } })).body.error).toBe("该用户还没有接受邀请");
  });

  it("reset password: a new temporary password, the old one and every session end; not for yourself or an invited account", async () => {
    const su = repo.createUser({ name: "苏晴", email: "su@x.cn", role: "user", status: "active", passwordHash: await hashPassword("old-pass-1") });
    const session = repo.createSession(su.id);
    const r = await call(userPassword.POST, { params: { id: su.id } });
    expect(r.body.tempPassword).toMatch(/^[A-Za-z2-9]{10}$/);
    expect(repo.sessionUser(session)).toBeNull();
    expect(repo.getUser(su.id)!.mustChangePassword).toBe(true);
    resetLoginThrottle();
    expect((await call(login.POST, { body: { email: "su@x.cn", password: "old-pass-1" }, ...anon })).status).toBe(401);
    expect((await call(login.POST, { body: { email: "su@x.cn", password: r.body.tempPassword }, ...anon })).status).toBe(200);
    expect((await call(userPassword.POST, { params: { id: admin().id } })).status).toBe(403);
    const inv = await newUser("link");
    expect((await call(userPassword.POST, { params: { id: inv.body.user.id } })).body.error).toBe("该用户还没有接受邀请");
  });

  it("re-sending an invite replaces the link: the old one stops working", async () => {
    const r = await newUser("link");
    const again = await call(userInvite.POST, { params: { id: r.body.user.id } });
    expect(again.body.inviteUrl).not.toBe(r.body.inviteUrl);
    expect((await call(invite.GET, { method: "GET", params: { token: token(r.body.inviteUrl) }, ...anon })).status).toBe(404);
    expect((await call(invite.GET, { method: "GET", params: { token: token(again.body.inviteUrl) }, ...anon })).status).toBe(200);
    const { user: su } = userCookie("su@x.cn");
    expect((await call(userInvite.POST, { params: { id: su.id } })).body.error).toBe("该用户已经接受邀请");
  });

  it("deleting a user hands their content to the admin who deletes; not yourself", async () => {
    const { user: su, cookie } = userCookie("su@x.cn");
    const pack = withAuth({ user: su, token: "t" }, () => repo.createPack("苏晴的包"));
    const r = await call(user.DELETE, { method: "DELETE", params: { id: su.id } });
    expect(r.status).toBe(200);
    expect(repo.getUser(su.id)).toBeUndefined();
    expect(repo.getPackOwner(pack.id)).toBe(admin().id);
    expect((await call(state.GET, { method: "GET", cookie })).status).toBe(401);
    expect((await call(user.DELETE, { method: "DELETE", params: { id: admin().id } })).body.error).toBe("不能删除自己");
    expect(await actions("user")).toEqual(["删除用户 · su"]);
  });
});

describe("admin · 操作日志", () => {
  it("logs sign-ins (failed ones too) and config saves (which sections); filters by type; admins only", async () => {
    resetLoginThrottle();
    repo.createUser({ name: "苏晴", email: "su@x.cn", role: "user", status: "active", passwordHash: await hashPassword("su-pass-1") });
    await call(login.POST, { body: { email: "su@x.cn", password: "wrong-pass" }, ...anon });
    await call(login.POST, { body: { email: "su@x.cn", password: "su-pass-1" }, ...anon });
    await call(config.PUT, { method: "PUT", params: { owner: "template" }, body: { ...repo.templateConfig(), defDur: 10, features: { ...repo.templateConfig().features, krea: true } } });
    const { user: su } = userCookie("chen@x.cn");
    await call(config.PUT, { method: "PUT", params: { owner: su.id }, body: { ...repo.userConfig(su.id), comfyUrl: "http://10.0.0.9:8188" } });
    expect(await actions("login")).toEqual(["登录 · su@x.cn", "登录失败 · su@x.cn · 邮箱或密码错误"]);
    expect(await actions("setting")).toEqual(["修改配置 · chen · ComfyUI", "修改配置 · 默认模板 · 功能开关、默认值"]);
    const all = (await call(log.GET, { method: "GET" })).body.entries;
    expect(all[0]).toMatchObject({ type: "setting", actorName: "测试管理员" });
    expect(all.at(-1)).toMatchObject({ type: "login", actorName: "su@x.cn", actorId: null });
    expect((await call(log.GET, { method: "GET", cookie: userCookie("chen@x.cn").cookie })).status).toBe(403);
  });
});
