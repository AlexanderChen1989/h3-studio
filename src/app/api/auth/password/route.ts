import { z } from "zod";
import { currentToken, currentUser } from "@/lib/auth/context";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { PasswordSchema } from "@/lib/auth/schemas";
import { json, readJson, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

/** Change your password: the current one is asked unless a temporary password forced the change; other sessions end. */
export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ current: z.string().max(200).optional(), next: PasswordSchema }));
  const user = currentUser();
  const hash = repo.userPasswordHash(user.id);
  if (!user.mustChangePassword && !(hash && b.current !== undefined && (await verifyPassword(b.current, hash)))) throw new UserError("当前密码不正确");
  if (hash && (await verifyPassword(b.next, hash))) throw new UserError("新密码不能和原密码相同");
  repo.updateUser(user.id, { passwordHash: await hashPassword(b.next), mustChangePassword: false });
  repo.deleteUserSessions(user.id, currentToken() ?? undefined);
  return json({ user: repo.getUser(user.id) });
}, { allowPasswordChange: true });
