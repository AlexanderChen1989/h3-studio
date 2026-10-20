import { randomBytes } from "node:crypto";
import { z } from "zod";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { loginFailed, loginLocked, loginSucceeded } from "@/lib/auth/throttle";
import { json, readJson, route, UserError, withSession } from "@/lib/http";
import * as repo from "@/lib/repo";

let decoy: Promise<string> | undefined;
const decoyHash = (): Promise<string> => (decoy ??= hashPassword(randomBytes(16).toString("hex")));

/** Signs in; every attempt goes to the 操作日志, a failed one under the email that was typed. */
export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ email: z.string().max(200), password: z.string().max(200) }));
  const email = b.email.trim().toLowerCase();
  const refuse = (message: string, status: number, reason = message): never => {
    repo.logEvent("login", "登录失败", `${email} · ${reason}`, { id: null, name: email });
    throw new UserError(message, status);
  };
  if (loginLocked(b.email)) refuse("登录失败次数过多，请 15 分钟后再试", 429, "失败次数过多，已锁定");
  // Counted before the slow check, so guesses sent in parallel meet the same limit; a success clears it.
  loginFailed(b.email);
  const user = repo.getUserByEmail(b.email);
  const hash = user ? repo.userPasswordHash(user.id) : null;
  // Unknown email and wrong password read the same — in what they say and in how long they take (one scrypt either
  // way) — so the form does not reveal which accounts exist.
  const ok = await verifyPassword(b.password, hash ?? (await decoyHash()));
  if (!user || !hash || !ok) return refuse("邮箱或密码错误", 401);
  if (user.status === "disabled") refuse("账号已被禁用，请联系管理员", 403, "账号已被禁用");
  loginSucceeded(b.email);
  repo.updateUser(user.id, { lastLoginAt: Date.now() });
  repo.logEvent("login", "登录", user.email, { id: user.id, name: user.name });
  return withSession(json({ user: repo.getUser(user.id) }), repo.createSession(user.id));
}, { public: true });
