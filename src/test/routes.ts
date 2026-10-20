import fs from "node:fs";
import { POST as upload } from "@/app/api/uploads/route";
import { SCOPE_COOKIE, SESSION_COOKIE } from "@/lib/http";
import * as repo from "@/lib/repo";
import type { User } from "@/lib/types";

/**
 * A session cookie for the test admin of the current data dir (created on first use). It views everyone's content
 * (查看范围 全部), so tests that make content straight through the repo, without an owner, see it as before accounts.
 */
export function testCookie(): string {
  const email = "test-admin@h3v.local";
  const u = repo.getUserByEmail(email) ?? repo.createUser({ name: "测试管理员", email, role: "admin", status: "active" });
  return `${SESSION_COOKIE}=${repo.createSession(u.id)}; ${SCOPE_COOKIE}=all`;
}

/** A session cookie for a fresh account (an ordinary user unless `role` says otherwise). */
export function userCookie(email: string, role: "admin" | "user" = "user"): { user: User; cookie: string } {
  const user = repo.getUserByEmail(email) ?? repo.createUser({ name: email.split("@")[0], email, role, status: "active" });
  return { user, cookie: `${SESSION_COOKIE}=${repo.createSession(user.id)}` };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (req: Request, ctx: any) => Promise<Response>;
/** Calls a route handler signed in as the test admin, or with `cookie`, or signed out (`cookie: ""`). */
export async function call(handler: Handler, o: { method?: string; body?: unknown; params?: Record<string, string>; url?: string; cookie?: string } = {}) {
  const cookie = o.cookie ?? testCookie();
  const req = new Request(o.url ?? "http://x/api", {
    method: o.method ?? "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: o.body === undefined ? undefined : JSON.stringify(o.body),
  });
  const res = await handler(req, { params: Promise.resolve(o.params ?? {}) });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}
export async function uploadFixture(abs: string, filename: string, cookie = testCookie()): Promise<{ uploadId: string; filename: string }> {
  const res = await upload(new Request(`http://x/api/uploads?filename=${encodeURIComponent(filename)}`, { method: "POST", body: fs.readFileSync(abs), headers: { cookie }, duplex: "half" } as RequestInit));
  return res.json();
}
