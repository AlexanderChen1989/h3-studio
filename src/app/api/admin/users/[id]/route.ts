import { z } from "zod";
import { currentUser } from "@/lib/auth/context";
import { json, readJson, route, UserError } from "@/lib/http";
import { ROLE_LABEL } from "@/lib/labels";
import * as repo from "@/lib/repo";
import type { User } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };
function target(id: string): User {
  const u = repo.getUser(id);
  if (!u) throw new UserError("用户不存在", 404);
  return u;
}
/** 至少保留一名启用的管理员: `u` may not stop being one if it is the last. */
function keepAnAdmin(u: User): void {
  const active = repo.listUsers().filter((x) => x.role === "admin" && x.status === "active");
  if (u.role === "admin" && u.status === "active" && active.length <= 1) throw new UserError("至少保留一名启用的管理员", 409);
}

const Quota = z.number().int("请填写整数").min(0, "额度不能为负").max(1_000_000);
const Patch = z.object({ role: z.enum(["admin", "user"]).optional(), status: z.enum(["active", "disabled"]).optional(), quotaVideoSec: Quota.optional(), quotaImages: Quota.optional() });
/** Role, 启用 / 禁用 and 额度 (applies at once). Nobody changes their own role or status; disabling signs the user out. */
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const b = await readJson(req, Patch);
  const me = currentUser(), u = target(id);
  if (b.role && b.role !== u.role) {
    if (id === me.id) throw new UserError("不能修改自己的角色", 403);
    if (b.role === "user") keepAnAdmin(u);
  }
  if (b.status && b.status !== u.status) {
    if (id === me.id) throw new UserError("不能禁用自己", 403);
    if (u.status === "invited") throw new UserError("该用户还没有接受邀请");
    if (b.status === "disabled") keepAnAdmin(u);
  }
  const user = repo.updateUser(id, b)!;
  if (user.role !== u.role) repo.logEvent("user", "修改角色", `${u.name} · ${ROLE_LABEL[u.role]} → ${ROLE_LABEL[user.role]}`);
  const quota = [
    user.quotaVideoSec !== u.quotaVideoSec && `视频 ${u.quotaVideoSec} → ${user.quotaVideoSec} 秒`,
    user.quotaImages !== u.quotaImages && `图片 ${u.quotaImages} → ${user.quotaImages} 张`,
  ].filter(Boolean);
  if (quota.length) repo.logEvent("user", "调整额度", `${u.name} · ${quota.join("，")}`);
  if (user.status !== u.status) {
    if (user.status === "disabled") repo.deleteUserSessions(id);
    repo.logEvent("user", user.status === "disabled" ? "禁用用户" : "启用用户", u.name);
  }
  return json({ user });
}, { admin: true });

/** 删除用户: the account, its sessions and config go; its content becomes the deleting admin's. Not yourself. */
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const me = currentUser();
  if (id === me.id) throw new UserError("不能删除自己", 403);
  const u = target(id);
  keepAnAdmin(u);
  repo.transferContent(id, me.id);
  repo.deleteConfig(id);
  repo.deleteUser(id);
  repo.logEvent("user", "删除用户", u.name);
  return json({ ok: true });
}, { admin: true });
