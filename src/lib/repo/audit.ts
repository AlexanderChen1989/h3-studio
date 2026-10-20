import { desc, eq, sql } from "drizzle-orm";
import { maybeUser } from "../auth/context";
import { getDb } from "../db";
import { auditLog } from "../db/schema";
import { newId } from "../ids";

export type AuditType = "login" | "user" | "setting";
export type AuditEntry = typeof auditLog.$inferSelect;

/** Adds an 操作日志 entry, by the signed-in user unless `actor` says otherwise (a sign-in, an accepted invite). */
export function logEvent(type: AuditType, action: string, detail: string, actor?: { id: string | null; name: string }): void {
  const u = actor ?? maybeUser() ?? { id: null, name: "系统" };
  getDb().insert(auditLog).values({ id: newId("lg"), at: Date.now(), actorId: u.id, actorName: u.name, type, action, detail: detail || "—" }).run();
}
/** Newest first (in writing order within a millisecond), of one type or all. */
export const listLog = (type?: AuditType, limit = 500): AuditEntry[] =>
  getDb().select().from(auditLog).where(type ? eq(auditLog.type, type) : undefined).orderBy(desc(auditLog.at), desc(sql`rowid`)).limit(limit).all();
