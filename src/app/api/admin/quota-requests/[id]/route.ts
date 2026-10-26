import { z } from "zod";
import { currentUser } from "@/lib/auth/context";
import { atomically } from "@/lib/db";
import { json, readJson, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), quotaVideoSec: z.number().int("请填写整数").min(0, "额度不能为负").max(1_000_000) }),
  z.object({ action: z.literal("reject") }),
]);
/** 批准 (sets the user's monthly video quota to `quotaVideoSec` at once) or 拒绝 a pending 申请额度; both are logged. */
export const POST = route(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const b = await readJson(req, Body);
  const me = currentUser();
  const r = repo.getQuotaRequest(id);
  if (!r) throw new UserError("申请不存在", 404);
  const u = repo.getUser(r.userId);
  if (!u) throw new UserError("用户不存在", 404);
  const request = atomically(() => {
    const d = repo.decideQuotaRequest(id, b.action === "approve" ? { status: "approved", granted: b.quotaVideoSec } : { status: "rejected" }, me.id);
    if (!d) throw new UserError("这条申请已经处理过了", 409);
    if (b.action === "approve") repo.updateUser(u.id, { quotaVideoSec: b.quotaVideoSec });
    return d;
  });
  if (b.action === "approve") repo.logEvent("user", "批准额度申请", `${u.name} · 视频 ${u.quotaVideoSec} → ${b.quotaVideoSec} 秒`);
  else repo.logEvent("user", "拒绝额度申请", u.name);
  return json({ request });
}, { admin: true });
