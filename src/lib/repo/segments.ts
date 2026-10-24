import { asc, eq } from "drizzle-orm";
import { getDb } from "../db";
import { segments } from "../db/schema";
import type { Ratio, Res } from "../dims";
import { newId } from "../ids";
import { MOTION_DEFAULT } from "../video-settings";
import type { Segment, SegmentMode, VideoModel } from "../types";
import { visible } from "./access";
import { getVideoOwner } from "./ownership";

const map = (r: typeof segments.$inferSelect): Segment => ({ ...r, genRatio: r.genRatio as Ratio | null, genRes: r.genRes as Res | null });
export const listSegments = (): Segment[] => getDb().select().from(segments).orderBy(asc(segments.position)).all().map(map);
export const listSegmentsForVideo = (videoId: string): Segment[] =>
  getDb().select().from(segments).where(eq(segments.videoId, videoId)).orderBy(asc(segments.position)).all().map(map);
/** The segment, if the signed-in user may open its video. */
export function getSegment(id: string): Segment | undefined {
  const r = getDb().select().from(segments).where(eq(segments.id, id)).get();
  return r && visible(getVideoOwner(r.videoId)) ? map(r) : undefined;
}
export function createSegment(input: { videoId: string; mode: SegmentMode; model: VideoModel; durationSec: number }): Segment {
  const existing = listSegmentsForVideo(input.videoId);
  const position = existing.reduce((m, s) => Math.max(m, s.position), 0) + 1;
  const row: Segment = {
    id: newId("sg"), ...input, position, name: `片段 ${existing.length + 1}`, prompt: "", rewrite: null,
    firstRes: null, lastRes: null, refs: [], status: "draft", stopped: false, outputFile: null, thumb: null,
    faceFix: false, sharpen: false, motion: MOTION_DEFAULT, genRatio: null, genRes: null, genDims: null, genSig: null, error: null, jobId: null, seed: null, takeId: null, subj: [], genPost: null, genBaseDims: null, genFps: null, dlg: [], dlgRes: null, voiceSrc: "tts",
  };
  getDb().insert(segments).values(row).run();
  return row;
}
export function updateSegment(id: string, patch: Partial<Omit<Segment, "id" | "videoId">>): Segment | undefined {
  if (!getSegment(id)) return undefined;
  if (Object.keys(patch).length) getDb().update(segments).set(patch).where(eq(segments.id, id)).run();
  return getSegment(id);
}
export function deleteSegment(id: string): void {
  if (getSegment(id)) getDb().delete(segments).where(eq(segments.id, id)).run();
}
