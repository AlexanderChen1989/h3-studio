import { describe, expect, it } from "vitest";
import { hashPassword } from "@/lib/auth/password";
import { SESSION_COOKIE } from "@/lib/http";
import * as repo from "@/lib/repo";
import { useTempDataDir } from "@/test/env";
import { call } from "@/test/routes";
import * as login from "./login/route";
import * as logout from "./logout/route";
import * as me from "./me/route";
import * as password from "./password/route";
import * as setup from "./setup/route";
import { resetLoginThrottle } from "@/lib/auth/throttle";

useTempDataDir();
const anon = { cookie: "" };
/** The session cookie a response sets ("" when it clears it). */
const setCookie = (h: Headers) => /h3v_session=([^;]*)/.exec(h.get("set-cookie") ?? "")?.[1];
const as = (token: string) => ({ cookie: `${SESSION_COOKIE}=${token}` });

describe("first admin (/setup)", () => {
  it("is offered while there are no users, creates an active admin, signs them in and gives them all existing content", async () => {
    const pack = repo.createPack(), video = repo.createVideo({ name: "旧视频", ratio: "16:9", res: "720P" });
    expect((await call(me.GET, { method: "GET", ...anon })).body).toEqual({ needsSetup: true, user: null, usage: null });
    const r = await call(setup.POST, { body: { name: "林舟", email: "Lin@Example.com", password: "s3cret-pass" }, ...anon });
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ name: "林舟", email: "lin@example.com", role: "admin", status: "active" });
    expect(r.headers.get("set-cookie")).toMatch(/h3v_session=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=34560000/); // the browser keeps it; the server ends it after 30 idle days
    expect(repo.sessionUser(setCookie(r.headers)!)?.id).toBe(r.body.user.id);
    expect(repo.getPackOwner(pack.id)).toBe(r.body.user.id);
    expect(repo.getVideoOwner(video.id)).toBe(r.body.user.id);
    expect(repo.userConfig(r.body.user.id)).toEqual(repo.templateConfig()); // a new install: the admin starts from the template
    const again = await call(setup.POST, { body: { name: "x", email: "x@x.co", password: "s3cret-pass" }, ...anon });
    expect(again.status).toBe(409);
    expect((await call(me.GET, { method: "GET", ...anon })).body).toEqual({ needsSetup: false, user: null, usage: null });
  });
  it("an upgraded install: the first admin takes over the settings of the run mode in use (here Dev)", async () => {
    const { getDb } = await import("@/lib/db");
    const { settings } = await import("@/lib/db/schema");
    const { splitUserConfigs } = await import("@/lib/db/data-migrations");
    getDb().insert(settings).values({ key: "app", value: { runMode: "dev", workflows: { img_t2i_qwen: { dev: "qwen-12", prod: "qwen-25" } } } }).run();
    splitUserConfigs(getDb());
    const r = await call(setup.POST, { body: { name: "林舟", email: "lin@example.com", password: "s3cret-pass" }, ...anon });
    expect(repo.userConfig(r.body.user.id).workflows.img_t2i_qwen).toBe("qwen-12");
    expect(repo.templateConfig().workflows.img_t2i_qwen).toBe("qwen-25");
  });
  it("two setups at the same moment make one admin; the other is told to sign in", async () => {
    const body = (email: string) => ({ body: { name: "林舟", email, password: "s3cret-pass" }, ...anon });
    const rs = await Promise.all([call(setup.POST, body("a@x.co")), call(setup.POST, body("b@x.co")), call(setup.POST, body("a@x.co"))]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(repo.countUsers()).toBe(1);
  });
  it("wants a name, an email and a password of 8+ characters", async () => {
    expect((await call(setup.POST, { body: { name: "", email: "a@b.co", password: "12345678" }, ...anon })).status).toBe(400);
    expect((await call(setup.POST, { body: { name: "a", email: "nope", password: "12345678" }, ...anon })).body.error).toBe("邮箱格式不正确");
    expect((await call(setup.POST, { body: { name: "a", email: "a@b.co", password: "1234567" }, ...anon })).body.error).toBe("密码至少 8 位");
  });
});

describe("login / logout", () => {
  const user = async (status: "active" | "disabled" | "invited" = "active") =>
    repo.createUser({ name: "苏晴", email: "su@x.co", role: "user", status, passwordHash: status === "invited" ? null : await hashPassword("right-pass") });

  it("signs in with the right password, updates the last login, and signs out", async () => {
    resetLoginThrottle();
    const u = await user();
    expect((await call(login.POST, { body: { email: "su@x.co", password: "wrong-pass" }, ...anon })).body.error).toBe("邮箱或密码错误");
    expect((await call(login.POST, { body: { email: "nobody@x.co", password: "right-pass" }, ...anon })).body.error).toBe("邮箱或密码错误");
    const r = await call(login.POST, { body: { email: "SU@x.co", password: "right-pass" }, ...anon });
    expect(r.status).toBe(200);
    const token = setCookie(r.headers)!;
    expect(repo.getUser(u.id)!.lastLoginAt).toBeGreaterThan(0);
    expect((await call(me.GET, { method: "GET", ...as(token) })).body.user.id).toBe(u.id);
    const out = await call(logout.POST, as(token));
    expect(setCookie(out.headers)).toBe("");
    expect(repo.sessionUser(token)).toBeNull();
  });

  it("explains a disabled or not-yet-activated account only to someone with its password", async () => {
    resetLoginThrottle();
    await user("disabled");
    expect((await call(login.POST, { body: { email: "su@x.co", password: "right-pass" }, ...anon })).body.error).toBe("账号已被禁用，请联系管理员");
  });

  it("locks an email for 15 minutes after 5 failures in a row", async () => {
    resetLoginThrottle();
    await user();
    for (let i = 0; i < 5; i++) await call(login.POST, { body: { email: "su@x.co", password: "nope-nope" }, ...anon });
    const r = await call(login.POST, { body: { email: "su@x.co", password: "right-pass" }, ...anon });
    expect(r.status).toBe(429);
    expect(r.body.error).toBe("登录失败次数过多，请 15 分钟后再试");
  });

  it("a burst of parallel guesses is held to the same 5 tries", async () => {
    resetLoginThrottle();
    await user();
    const tries = [...Array.from({ length: 29 }, () => "nope-nope"), "right-pass"].map((password) => call(login.POST, { body: { email: "su@x.co", password }, ...anon }));
    const statuses = (await Promise.all(tries)).map((r) => r.status);
    expect(statuses.filter((s) => s === 401).length).toBeLessThanOrEqual(5);
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThanOrEqual(24);
    expect(statuses.at(-1)).toBe(429); // the right password, too late
  });
});

describe("invite links in the debug log", () => {
  it("never shows the token, also when the request fails", async () => {
    const { captureDebugLog } = await import("@/test/debug-log");
    const { vi } = await import("vitest");
    const out = captureDebugLog();
    const inv = await import("./invite/[token]/route");
    const u = repo.createUser({ name: "周宁", email: "zhou@x.co", role: "user", status: "invited" });
    const token = repo.createInvite(u.id);
    expect((await call(inv.POST, { params: { token }, body: { password: "short" }, url: `http://x/api/auth/invite/${token}`, ...anon })).status).toBe(400);
    expect(out.join("\n")).toContain("/api/auth/invite/…");
    expect(out.join("\n")).not.toContain(token);
    vi.restoreAllMocks(); vi.unstubAllEnvs();
  });
});

describe("change password", () => {
  it("needs the current password, then signs out the other sessions", async () => {
    const u = repo.createUser({ name: "陈默", email: "chen@x.co", role: "user", status: "active", passwordHash: await hashPassword("old-pass-1") });
    const mine = repo.createSession(u.id), other = repo.createSession(u.id);
    expect((await call(password.POST, { body: { current: "wrong", next: "new-pass-1" }, ...as(mine) })).body.error).toBe("当前密码不正确");
    expect((await call(password.POST, { body: { current: "old-pass-1", next: "short" }, ...as(mine) })).body.error).toBe("密码至少 8 位");
    expect((await call(password.POST, { body: { current: "old-pass-1", next: "new-pass-1" }, ...as(mine) })).status).toBe(200);
    expect(repo.sessionUser(mine)?.id).toBe(u.id);
    expect(repo.sessionUser(other)).toBeNull();
  });
  it("a forced change (temporary password) needs no current password and lifts the hold", async () => {
    const u = repo.createUser({ name: "何川", email: "he@x.co", role: "user", status: "active", passwordHash: await hashPassword("Temp12345x"), mustChangePassword: true });
    const t = repo.createSession(u.id);
    expect((await call(me.GET, { method: "GET", ...as(t) })).body.user.mustChangePassword).toBe(true);
    expect((await call(password.POST, { body: { next: "mine-now-1" }, ...as(t) })).status).toBe(200);
    expect(repo.getUser(u.id)!.mustChangePassword).toBe(false);
  });
});
