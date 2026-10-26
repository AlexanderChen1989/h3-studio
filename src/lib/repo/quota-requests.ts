import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import { getDb } from "../db";
import { quotaRequests } from "../db/schema";
import { newId } from "../ids";
import type { QuotaRequest } from "../types";

export function createQuotaRequest(userId: string, note: string): QuotaRequest {
  const row: QuotaRequest = { id: newId("qr"), userId, note: note.trim(), status: "pending", createdAt: Date.now(), decidedAt: null, decidedBy: null, granted: null };
  getDb().insert(quotaRequests).values(row).run();
  return row;
}
export const getQuotaRequest = (id: string): QuotaRequest | undefined => getDb().select().from(quotaRequests).where(eq(quotaRequests.id, id)).get();
/** The user's latest request, whatever its status (in writing order within a millisecond). */
export const latestQuotaRequest = (userId: string): QuotaRequest | undefined =>
  getDb().select().from(quotaRequests).where(eq(quotaRequests.userId, userId)).orderBy(desc(quotaRequests.createdAt), desc(sql`rowid`)).get();
export const pendingQuotaRequest = (userId: string): QuotaRequest | undefined =>
  getDb().select().from(quotaRequests).where(and(eq(quotaRequests.userId, userId), eq(quotaRequests.status, "pending"))).get();
/** Pending requests oldest first, then the latest `decided` decided ones. */
export function listQuotaRequests(decided = 50): QuotaRequest[] {
  const db = getDb();
  return [
    ...db.select().from(quotaRequests).where(eq(quotaRequests.status, "pending")).orderBy(asc(quotaRequests.createdAt), asc(sql`rowid`)).all(),
    ...db.select().from(quotaRequests).where(ne(quotaRequests.status, "pending")).orderBy(desc(quotaRequests.decidedAt), desc(sql`rowid`)).limit(decided).all(),
  ];
}
export const countPendingQuotaRequests = (): number => getDb().select({ n: count() }).from(quotaRequests).where(eq(quotaRequests.status, "pending")).get()!.n;
/** Approves (with the new quota) or rejects a pending request; undefined when it is not pending (any more). */
export function decideQuotaRequest(id: string, d: { status: "approved"; granted: number } | { status: "rejected" }, by: string): QuotaRequest | undefined {
  const set = { status: d.status, granted: d.status === "approved" ? d.granted : null, decidedAt: Date.now(), decidedBy: by };
  const ok = getDb().update(quotaRequests).set(set).where(and(eq(quotaRequests.id, id), eq(quotaRequests.status, "pending"))).run().changes === 1;
  return ok ? getQuotaRequest(id) : undefined;
}
