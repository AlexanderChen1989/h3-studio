import { currentUser } from "@/lib/auth/context";
import { hashPassword, tempPassword } from "@/lib/auth/password";
import { json, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

/** 重置密码: a temporary password, shown once; the old password and every session end, and it must be changed. */
export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (id === currentUser().id) throw new UserError("请在头像菜单里修改自己的密码", 403);
  const u = repo.getUser(id);
  if (!u) throw new UserError("用户不存在", 404);
  if (u.status === "invited") throw new UserError("该用户还没有接受邀请");
  const temp = tempPassword();
  repo.updateUser(id, { passwordHash: await hashPassword(temp), mustChangePassword: true });
  repo.deleteUserSessions(id);
  repo.logEvent("user", "重置密码", u.name);
  return json({ tempPassword: temp });
}, { admin: true });
