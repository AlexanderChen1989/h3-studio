import { asc, eq } from "drizzle-orm";
import { getDb } from "../db";
import { segments } from "../db/schema";
import type { Ratio, Res } from "../dims";
import { newId } from "../ids";
import { MOTION_DEFAULT } from "../video-settings";
import type { Segment, SegmentMode, VideoModel } from "../types";
import { visible } from "./access";
import { getVideoOwner } from "./ownership";

/** A row as a Segment; the columns retired with TTS (dlg, dlgRes, voiceSrc) stay in the database only. */
const map = ({ dlg: _dlg, dlgRes: _dlgRes, voiceSrc: _voiceSrc, ...r }: typeof segments.$inferSelect): Segment => ({ ...r, genRatio: r.genRatio as Ratio | null, genRes: r.genRes as Res | null });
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
    faceFix: false, sharpen: false, motion: MOTION_DEFAULT, genRatio: null, genRes: null, genDims: null, genSig: null, error: null, jobId: null, seed: null, takeId: null, subj: [], genPost: null, genBaseDims: null, genFps: null, refVoice: {}, swDismiss: false,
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

/**
 * 复制片段 (design 2026-10-25): a copy right after the segment — its materials, 图片音色, prompt, rewrite and settings —
 * as a draft without takes; the segments after it move down one.
 */
export function duplicateSegment(id: string): Segment | undefined {
  const s = getSegment(id);
  if (!s) return undefined;
  const row: Segment = {
    ...s, id: newId("sg"), name: `${s.name} 副本`, position: s.position + 1, status: "draft", stopped: false, outputFile: null, thumb: null,
    genRatio: null, genRes: null, genDims: null, genSig: null, error: null, jobId: null, seed: null, takeId: null, genPost: null, genBaseDims: null, genFps: null,
  };
  getDb().transaction((tx) => {
    for (const g of listSegmentsForVideo(s.videoId)) if (g.position > s.position) tx.update(segments).set({ position: g.position + 1 }).where(eq(segments.id, g.id)).run();
    tx.insert(segments).values(row).run();
  });
  return getSegment(row.id);
}

/** 前移 / 后移一位 (design 2026-10-25): swaps the segment with its neighbour; false when it is already at that end. */
export function moveSegment(id: string, by: -1 | 1): boolean {
  const s = getSegment(id);
  if (!s) return false;
  const list = listSegmentsForVideo(s.videoId);
  const other = list[list.findIndex((g) => g.id === id) + by];
  if (!other) return false;
  getDb().transaction((tx) => {
    tx.update(segments).set({ position: other.position }).where(eq(segments.id, s.id)).run();
    tx.update(segments).set({ position: s.position }).where(eq(segments.id, other.id)).run();
  });
  return true;
}
