import { asc, eq } from "drizzle-orm";
import { maybeUser } from "../auth/context";
import { getDb } from "../db";
import { videoPacks, videos } from "../db/schema";
import type { Ratio, Res } from "../dims";
import { newId } from "../ids";
import type { Video } from "../types";
import { visible } from "./access";
import { getPack } from "./packs";
import { vMotion, vRefine, type MotionCfg, type RefineCfg } from "../video-settings";

/** A row as a Video; voiceBind (retired with TTS) stays in the database only. */
function withPacks({ voiceBind: _voiceBind, ...row }: typeof videos.$inferSelect): Video {
  const packIds = getDb().select().from(videoPacks).where(eq(videoPacks.videoId, row.id)).all().map((r) => r.packId);
  return { ...row, ratio: row.ratio as Ratio, res: row.res as Res, packIds, motion: vMotion(row), refine: vRefine(row) };
}
export const listVideos = (): Video[] => getDb().select().from(videos).orderBy(asc(videos.createdAt)).all().map(withPacks);
/** The video, if the signed-in user may open it (design v29). */
export function getVideo(id: string): Video | undefined {
  const row = getDb().select().from(videos).where(eq(videos.id, id)).get();
  return row && visible(row.ownerId) ? withPacks(row) : undefined;
}
export function createVideo(input: { name: string; ratio: Ratio; res: Res }): Video {
  const row = { id: newId("vd"), ownerId: maybeUser()?.id ?? null, createdAt: Date.now(), ...input };
  getDb().insert(videos).values(row).run();
  return { ...row, packIds: [], motion: vMotion({}), refine: vRefine({}) };
}
export function updateVideo(id: string, patch: Partial<{ name: string; ratio: Ratio; res: Res; packIds: string[]; motion: MotionCfg; refine: RefineCfg }>): Video | undefined {
  if (!getVideo(id)) return undefined;
  const { packIds, refine, ...rest } = patch;
  if (refine) Object.assign(rest, { refine: vRefine({ refine }) });
  const cols = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
  getDb().transaction((tx) => {
    if (Object.keys(cols).length) tx.update(videos).set(cols).where(eq(videos.id, id)).run();
    if (packIds) {
      tx.delete(videoPacks).where(eq(videoPacks.videoId, id)).run();
      for (const packId of [...new Set(packIds)]) if (getPack(packId)) tx.insert(videoPacks).values({ videoId: id, packId }).run();
    }
  });
  return getVideo(id);
}
export function deleteVideo(id: string): void {
  if (getVideo(id)) getDb().delete(videos).where(eq(videos.id, id)).run();
}
