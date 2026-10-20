import { z } from "zod";
import { hashPassword, tempPassword } from "@/lib/auth/password";
import { EmailSchema, NameSchema } from "@/lib/auth/schemas";
import { configDiff } from "@/lib/config-diff";
import { json, readJson, route, UserError } from "@/lib/http";
import { ROLE_LABEL } from "@/lib/labels";
import { monthStart } from "@/lib/quota";
import { atomically } from "@/lib/db";
import * as repo from "@/lib/repo";

/** 用户管理: everyone, with this month's usage and how many 配置管理 sections differ from the template. */
export const GET = route(async () => {
  const template = repo.templateConfig(), since = monthStart();
  return json({ users: repo.listUsers().map((user) => ({ user, usage: repo.usageTotals(user.id, since), configDiff: configDiff(repo.userConfig(user.id), template).length })) });
}, { admin: true });

const Quota = z.number().int("请填写整数").min(0, "额度不能为负").max(1_000_000);
const NewUserSchema = z.object({
  name: NameSchema, email: EmailSchema, role: z.enum(["admin", "user"]), quotaVideoSec: Quota, quotaImages: Quota, method: z.enum(["link", "pwd"]),
});
/**
 * 邀请 / 新建用户: an invited account and a one-time link (邀请链接), or an active account with a temporary password that
 * must be changed at first login (直接创建). The new account starts from a copy of the template.
 */
export const POST = route(async (req: Request) => {
  const b = await readJson(req, NewUserSchema);
  if (repo.getUserByEmail(b.email)) throw new UserError("该邮箱已存在", 409);
  const link = b.method === "link";
  const temp = link ? null : tempPassword();
  const passwordHash = temp ? await hashPassword(temp) : null;
  const user = atomically(() => {
    if (repo.getUserByEmail(b.email)) throw new UserError("该邮箱已存在", 409); // again: another create may have run meanwhile
    const u = repo.createUser({ name: b.name, email: b.email, role: b.role, status: link ? "invited" : "active", passwordHash, mustChangePassword: !link, quotaVideoSec: b.quotaVideoSec, quotaImages: b.quotaImages });
    repo.userConfig(u.id);
    return u;
  });
  repo.logEvent("user", link ? "邀请用户" : "新建用户", `${user.name} · ${ROLE_LABEL[user.role]}`);
  return json(link ? { user, inviteUrl: `/invite/${repo.createInvite(user.id)}` } : { user, tempPassword: temp });
}, { admin: true });
