import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb } from "../db";
import { invites } from "../db/schema";
import type { User } from "../types";
import { getUser } from "./users";

const DAY = 86_400_000;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** A one-time link for an invited account, valid 7 days (design v29); earlier links of that account stop working. */
export function createInvite(userId: string, now = Date.now()): string {
  const token = randomBytes(32).toString("base64url");
  getDb().transaction((tx) => {
    tx.delete(invites).where(eq(invites.userId, userId)).run();
    tx.insert(invites).values({ tokenHash: hash(token), userId, createdAt: now, expiresAt: now + 7 * DAY, usedAt: null }).run();
  });
  return token;
}
/** The invited account a link opens, while it is unused, unexpired and the account still waits for it. */
export function inviteUser(token: string, now = Date.now()): User | null {
  const row = getDb().select().from(invites).where(and(eq(invites.tokenHash, hash(token)), isNull(invites.usedAt), gt(invites.expiresAt, now))).get();
  const user = row ? getUser(row.userId) : undefined;
  return user?.status === "invited" ? user : null;
}
export function useInvite(token: string, now = Date.now()): void {
  getDb().update(invites).set({ usedAt: now }).where(eq(invites.tokenHash, hash(token))).run();
}
