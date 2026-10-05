import { asc, eq } from "drizzle-orm";
import { getDb } from "../db";
import { videoPacks, videos } from "../db/schema";
import type { Ratio, Res } from "../dims";
import { newId } from "../ids";
import type { Video } from "../types";

function withPacks(row: typeof videos.$inferSelect): Video {
  const packIds = getDb().select().from(videoPacks).where(eq(videoPacks.videoId, row.id)).all().map((r) => r.packId);
  return { ...row, ratio: row.ratio as Ratio, res: row.res as Res, packIds };
}
export const listVideos = (): Video[] => getDb().select().from(videos).orderBy(asc(videos.createdAt)).all().map(withPacks);
export function getVideo(id: string): Video | undefined {
  const row = getDb().select().from(videos).where(eq(videos.id, id)).get();
  return row ? withPacks(row) : undefined;
}
export function createVideo(input: { name: string; ratio: Ratio; res: Res }): Video {
  const row = { id: newId("vd"), createdAt: Date.now(), ...input };
  getDb().insert(videos).values(row).run();
  return { ...row, packIds: [] };
}
export function updateVideo(id: string, patch: Partial<{ name: string; ratio: Ratio; res: Res; packIds: string[] }>): Video | undefined {
  const { packIds, ...cols } = patch;
  getDb().transaction((tx) => {
    if (Object.keys(cols).length) tx.update(videos).set(cols).where(eq(videos.id, id)).run();
    if (packIds) {
      tx.delete(videoPacks).where(eq(videoPacks.videoId, id)).run();
      for (const packId of [...new Set(packIds)]) tx.insert(videoPacks).values({ videoId: id, packId }).run();
    }
  });
  return getVideo(id);
}
export function deleteVideo(id: string): void {
  getDb().delete(videos).where(eq(videos.id, id)).run();
}
