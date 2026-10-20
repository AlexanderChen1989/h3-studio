import { json, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

/** 重新发送邀请: a new link to copy; the earlier one stops working. */
export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const u = repo.getUser(id);
  if (!u) throw new UserError("用户不存在", 404);
  if (u.status !== "invited") throw new UserError("该用户已经接受邀请");
  repo.logEvent("user", "重发邀请", u.name);
  return json({ inviteUrl: `/invite/${repo.createInvite(id)}` });
}, { admin: true });
