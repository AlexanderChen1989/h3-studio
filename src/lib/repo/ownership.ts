import { eq, isNull } from "drizzle-orm";
import { getDb } from "../db";
import { jobs, packs, videos, voices } from "../db/schema";

/** Content made before accounts (no owner) goes to `userId`: the first admin (design v29). */
export function claimUnownedContent(userId: string): void {
  const db = getDb();
  db.transaction((tx) => {
    for (const t of [packs, voices, videos, jobs]) tx.update(t).set({ ownerId: userId }).where(isNull(t.ownerId)).run();
  });
}
/** 删除用户 (design v29): what `fromId` made becomes `toId`'s (the admin who deletes the account). */
export function transferContent(fromId: string, toId: string): void {
  getDb().transaction((tx) => {
    for (const t of [packs, voices, videos, jobs]) tx.update(t).set({ ownerId: toId }).where(eq(t.ownerId, fromId)).run();
  });
}
export const getPackOwner = (id: string): string | null => getDb().select({ o: packs.ownerId }).from(packs).where(eq(packs.id, id)).get()?.o ?? null;
export const getVideoOwner = (id: string): string | null => getDb().select({ o: videos.ownerId }).from(videos).where(eq(videos.id, id)).get()?.o ?? null;
