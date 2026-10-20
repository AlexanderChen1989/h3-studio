import { createHash, randomBytes } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { getDb } from "../db";
import { sessions } from "../db/schema";
import type { User } from "../types";
import { getUser } from "./users";

const DAY = 86_400_000;
export const SESSION_DAYS = 30;
const hash = (token: string): string => createHash("sha256").update(token).digest("hex");

/** A new login for `userId`; returns the cookie token (only its hash is stored). */
export function createSession(userId: string, now = Date.now()): string {
  const token = randomBytes(32).toString("base64url");
  getDb().insert(sessions).values({ id: hash(token), userId, createdAt: now, lastSeenAt: now, expiresAt: now + SESSION_DAYS * DAY }).run();
  return token;
}

/** The active user a token belongs to; expired sessions are dropped, live ones slide forward (at most hourly). */
export function sessionUser(token: string, now = Date.now()): User | null {
  const id = hash(token);
  const s = getDb().select().from(sessions).where(eq(sessions.id, id)).get();
  if (!s) return null;
  const user = s.expiresAt > now ? getUser(s.userId) : null;
  if (!user || user.status !== "active") { // expired, or the account is gone or disabled
    getDb().delete(sessions).where(eq(sessions.id, id)).run();
    return null;
  }
  if (now - s.lastSeenAt >= 3_600_000) getDb().update(sessions).set({ lastSeenAt: now, expiresAt: now + SESSION_DAYS * DAY }).where(eq(sessions.id, id)).run();
  return user;
}

export const deleteSession = (token: string): void => void getDb().delete(sessions).where(eq(sessions.id, hash(token))).run();
/** Logs a user out everywhere, except the session `keepToken` if given. */
export function deleteUserSessions(userId: string, keepToken?: string): void {
  const where = keepToken ? and(eq(sessions.userId, userId), ne(sessions.id, hash(keepToken))) : eq(sessions.userId, userId);
  getDb().delete(sessions).where(where).run();
}
