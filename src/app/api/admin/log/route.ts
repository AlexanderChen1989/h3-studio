import { json, route } from "@/lib/http";
import * as repo from "@/lib/repo";
import type { AuditType } from "@/lib/repo/audit";

const TYPES = new Set<AuditType>(["login", "user", "setting"]);
/** 操作日志, newest first; `?type=login | user | setting` narrows it. */
export const GET = route(async (req: Request) => {
  const type = new URL(req.url).searchParams.get("type") as AuditType | null;
  return json({ entries: repo.listLog(type && TYPES.has(type) ? type : undefined) });
}, { admin: true });
