import { z } from "zod";
import { currentUser } from "@/lib/auth/context";
import { atomically } from "@/lib/db";
import { json, readJson, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

/** 申请额度 (员工移动端 2026-10-26): more video seconds this month, with an optional note; one pending request at a time. */
export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ note: z.string().trim().max(200).optional() }));
  const me = currentUser();
  const request = atomically(() => {
    if (repo.pendingQuotaRequest(me.id)) throw new UserError("已有待处理的申请，请等管理员处理", 409);
    return repo.createQuotaRequest(me.id, b.note ?? "");
  });
  return json({ request });
});
