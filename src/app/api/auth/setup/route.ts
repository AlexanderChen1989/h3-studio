import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { EmailSchema, NameSchema, PasswordSchema } from "@/lib/auth/schemas";
import { json, readJson, route, UserError, withSession } from "@/lib/http";
import * as repo from "@/lib/repo";

/** The first admin, while there are no users yet; everything made before accounts becomes theirs, and so do the former Dev settings. */
export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ name: NameSchema, email: EmailSchema, password: PasswordSchema }));
  if (repo.countUsers() > 0) throw new UserError("已有管理员，请直接登录", 409);
  const user = repo.createUser({ name: b.name, email: b.email, role: "admin", status: "active", passwordHash: await hashPassword(b.password), quotaVideoSec: 900, quotaImages: 600 });
  repo.claimUnownedContent(user.id);
  repo.claimFirstAdminConfig(user.id);
  repo.updateUser(user.id, { lastLoginAt: Date.now() });
  return withSession(json({ user: repo.getUser(user.id) }), repo.createSession(user.id));
}, { public: true });
