import { z } from "zod";
import { verifyPassword } from "@/lib/auth/password";
import { loginFailed, loginLocked, loginSucceeded } from "@/lib/auth/throttle";
import { json, readJson, route, UserError, withSession } from "@/lib/http";
import * as repo from "@/lib/repo";

export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ email: z.string().max(200), password: z.string().max(200) }));
  if (loginLocked(b.email)) throw new UserError("登录失败次数过多，请 15 分钟后再试", 429);
  const user = repo.getUserByEmail(b.email);
  const hash = user ? repo.userPasswordHash(user.id) : null;
  // Unknown email and wrong password read the same, so the form does not reveal which accounts exist.
  if (!user || !hash || !(await verifyPassword(b.password, hash))) {
    loginFailed(b.email);
    throw new UserError("邮箱或密码错误", 401);
  }
  if (user.status === "disabled") throw new UserError("账号已被禁用，请联系管理员", 403);
  loginSucceeded(b.email);
  repo.updateUser(user.id, { lastLoginAt: Date.now() });
  return withSession(json({ user: repo.getUser(user.id) }), repo.createSession(user.id));
}, { public: true });
