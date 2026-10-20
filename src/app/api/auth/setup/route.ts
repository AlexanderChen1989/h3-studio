import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { EmailSchema, NameSchema, PasswordSchema } from "@/lib/auth/schemas";
import { json, readJson, route, UserError, withSession } from "@/lib/http";
import { atomically } from "@/lib/db";
import * as repo from "@/lib/repo";

/** The first admin, while there are no users yet; everything made before accounts becomes theirs, and so do the former Dev settings. */
export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ name: NameSchema, email: EmailSchema, password: PasswordSchema }));
  if (repo.countUsers() > 0) throw new UserError("已有管理员，请直接登录", 409);
  const passwordHash = await hashPassword(b.password);
  // Checked again with the insert, in one step: two setups at once must not both make an admin.
  const user = atomically(() => {
    if (repo.countUsers() > 0) throw new UserError("已有管理员，请直接登录", 409);
    const u = repo.createUser({ name: b.name, email: b.email, role: "admin", status: "active", passwordHash, quotaVideoSec: 900, quotaImages: 600 });
    repo.claimUnownedContent(u.id);
    repo.claimFirstAdminConfig(u.id);
    repo.updateUser(u.id, { lastLoginAt: Date.now() });
    return u;
  });
  return withSession(json({ user: repo.getUser(user.id) }), repo.createSession(user.id));
}, { public: true });
