import { z } from "zod";
import { verifyPassword } from "@/lib/auth/password";
import { loginFailed, loginLocked, loginSucceeded } from "@/lib/auth/throttle";
import { json, readJson, route, UserError, withSession } from "@/lib/http";
import * as repo from "@/lib/repo";

/** Signs in; every attempt goes to the 操作日志, a failed one under the email that was typed. */
export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ email: z.string().max(200), password: z.string().max(200) }));
  const email = b.email.trim().toLowerCase();
  const refuse = (message: string, status: number, reason = message): never => {
    repo.logEvent("login", "登录失败", `${email} · ${reason}`, { id: null, name: email });
    throw new UserError(message, status);
  };
  if (loginLocked(b.email)) refuse("登录失败次数过多，请 15 分钟后再试", 429, "失败次数过多，已锁定");
  const user = repo.getUserByEmail(b.email);
  const hash = user ? repo.userPasswordHash(user.id) : null;
  // Unknown email and wrong password read the same, so the form does not reveal which accounts exist.
  if (!user || !hash || !(await verifyPassword(b.password, hash))) {
    loginFailed(b.email);
    return refuse("邮箱或密码错误", 401);
  }
  if (user.status === "disabled") refuse("账号已被禁用，请联系管理员", 403, "账号已被禁用");
  loginSucceeded(b.email);
  repo.updateUser(user.id, { lastLoginAt: Date.now() });
  repo.logEvent("login", "登录", user.email, { id: user.id, name: user.name });
  return withSession(json({ user: repo.getUser(user.id) }), repo.createSession(user.id));
}, { public: true });
