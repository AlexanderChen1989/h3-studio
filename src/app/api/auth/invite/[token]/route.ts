import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { PasswordSchema } from "@/lib/auth/schemas";
import { json, readJson, route, UserError, withSession } from "@/lib/http";
import * as repo from "@/lib/repo";

type Ctx = { params: Promise<{ token: string }> };
function invited(token: string) {
  const user = repo.inviteUser(token);
  if (!user) throw new UserError("邀请链接无效或已过期", 404);
  return user;
}

/** Who the /invite link is for. Public: the invited person is not signed in yet. */
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const { name, email } = invited((await ctx.params).token);
  return json({ name, email });
}, { public: true });

/** 接受邀请: sets the password, switches the account on, uses up the link and signs in. */
export const POST = route(async (req: Request, ctx: Ctx) => {
  const { token } = await ctx.params;
  const { password } = await readJson(req, z.object({ password: PasswordSchema }));
  const u = invited(token);
  const passwordHash = await hashPassword(password);
  if (!repo.inviteUser(token)) throw new UserError("邀请链接无效或已过期", 404); // used, replaced or the account deleted meanwhile
  const user = repo.updateUser(u.id, { passwordHash, status: "active", mustChangePassword: false, lastLoginAt: Date.now() })!;
  repo.useInvite(token);
  repo.logEvent("user", "接受邀请", user.name, { id: user.id, name: user.name });
  return withSession(json({ user }), repo.createSession(user.id));
}, { public: true });
