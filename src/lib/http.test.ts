import { describe, expect, it } from "vitest";
import { z } from "zod";
import { captureDebugLog, restoreDebugLog } from "@/test/debug-log";
import { useTempDataDir } from "@/test/env";
import { currentUser } from "./auth/context";
import { ComfyError } from "./comfy/client";
import { route, SESSION_COOKIE, UserError } from "./http";
import * as repo from "./repo";

useTempDataDir();

describe("API errors in the debug log (H3V_DEBUG=1)", () => {
  restoreDebugLog();
  it("logs the request and the message of each error it answers", async () => {
    const out = captureDebugLog();
    const post = (url: string) => new Request(url, { method: "POST" });
    expect((await route(async (_req: Request) => { throw new UserError("片段正在生成中", 409); }, { public: true })(post("http://x/api/segments/sg_1/generate"))).status).toBe(409);
    expect((await route(async (_req: Request) => { throw new ComfyError("ComfyUI 未连接：fetch failed"); }, { public: true })(post("http://x/api/videos/vd_1/post"))).status).toBe(503);
    expect((await route(async (_req: Request) => z.object({ n: z.number({ error: "n 必须是数字" }) }).parse({}) && Response.json({}), { public: true })(post("http://x/api/settings"))).status).toBe(400);
    expect(out).toEqual([
      "api     POST /api/segments/sg_1/generate → 409 片段正在生成中",
      "api     POST /api/videos/vd_1/post → 503 ComfyUI 未连接：fetch failed",
      "api     POST /api/settings → 400 n 必须是数字",
    ]);
  });
});

describe("route() — login and permissions", () => {
  const user = (role: "admin" | "user" = "user", extra: Partial<Parameters<typeof repo.updateUser>[1]> = {}) => {
    const u = repo.createUser({ name: role, email: `${role}${Math.random()}@x.co`, role, status: "active" });
    if (Object.keys(extra).length) repo.updateUser(u.id, extra);
    return { u, cookie: `a=1; ${SESSION_COOKIE}=${repo.createSession(u.id)}` };
  };
  const req = (cookie?: string, init: RequestInit = {}) =>
    new Request("http://studio.local/api/x", { ...init, headers: { host: "studio.local", ...(cookie ? { cookie } : {}), ...(init.headers as object) } });
  const who = route(async (_req: Request) => Response.json({ id: currentUser().id }));

  it("answers 401 without a valid session and runs the handler as the session's user", async () => {
    expect((await who(req())).status).toBe(401);
    expect(await (await who(req())).json()).toEqual({ error: "请先登录" });
    expect((await who(req(`${SESSION_COOKIE}=forged`))).status).toBe(401);
    const { u, cookie } = user();
    expect(await (await who(req(cookie))).json()).toEqual({ id: u.id });
    repo.updateUser(u.id, { status: "disabled" });
    expect((await who(req(cookie))).status).toBe(401);
  });

  it("holds a user who must change their password to the password routes", async () => {
    const { cookie } = user("user", { mustChangePassword: true });
    const r = await who(req(cookie));
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "请先修改密码", code: "must_change_password" });
    expect((await route(async (_req: Request) => Response.json({}), { allowPasswordChange: true })(req(cookie))).status).toBe(200);
  });

  it("keeps admin routes to admins; public routes need no session", async () => {
    const admin = route(async (_req: Request) => Response.json({}), { admin: true });
    expect((await admin(req(user("user").cookie))).status).toBe(403);
    expect((await admin(req(user("admin").cookie))).status).toBe(200);
    expect((await route(async (_req: Request) => Response.json({}), { public: true })(req())).status).toBe(200);
  });

  it("refuses writes from another site", async () => {
    const { cookie } = user();
    const post = (origin?: string) => who(req(cookie, { method: "POST", headers: origin ? { origin } : {} }));
    expect((await post("http://evil.example")).status).toBe(403);
    expect((await post("http://studio.local")).status).toBe(200);
    expect((await post()).status).toBe(200); // no Origin: not a browser cross-site request
  });
});
