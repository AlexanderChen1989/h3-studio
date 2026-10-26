import { json, route } from "@/lib/http";
import { monthStart } from "@/lib/quota";
import * as repo from "@/lib/repo";
import type { AdminQuotaRequest } from "@/lib/types";

/** 用户管理 · 额度申请: pending requests first, with each user's quota and this month's use, then recent decisions. */
export const GET = route(async () => {
  const since = monthStart();
  const requests: AdminQuotaRequest[] = repo.listQuotaRequests().map((r) => {
    const u = repo.getUser(r.userId);
    return {
      ...r, user: u ? { id: u.id, name: u.name, email: u.email, quotaVideoSec: u.quotaVideoSec } : null,
      usedVideoSec: repo.usageTotals(r.userId, since).videoSec, decidedByName: r.decidedBy ? repo.getUser(r.decidedBy)?.name ?? null : null,
    };
  });
  return json({ requests });
}, { admin: true });
