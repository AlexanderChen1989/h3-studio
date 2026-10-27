import { asc, eq, sql } from "drizzle-orm";
import { getDb } from "../db";
import { segmentTakes } from "../db/schema";
import type { Ratio, Res } from "../dims";
import { newId } from "../ids";
import type { Segment, Take } from "../types";
import { getSegment, updateSegment } from "./segments";

const map = (r: typeof segmentTakes.$inferSelect): Take => ({ ...r, genRatio: r.genRatio as Ratio | null, genRes: r.genRes as Res | null });
const oldestFirst = [asc(segmentTakes.createdAt), sql`rowid`] as const;
export const listTakes = (): Take[] => getDb().select().from(segmentTakes).orderBy(...oldestFirst).all().map(map);
export const listTakesForSegment = (segmentId: string): Take[] =>
  getDb().select().from(segmentTakes).where(eq(segmentTakes.segmentId, segmentId)).orderBy(...oldestFirst).all().map(map);
/** The take, if the signed-in user may open its segment. */
export function getTake(id: string): Take | undefined {
  const r = getDb().select().from(segmentTakes).where(eq(segmentTakes.id, id)).get();
  return r && getSegment(r.segmentId) ? map(r) : undefined;
}
type Optional = "post" | "sourceTakeId" | "baseDims" | "sentPrompt" | "fps" | "paramSig" | "workflowName" | "recipe" | "workflowGraph";
export function createTake(input: Omit<Take, "id" | Optional> & Partial<Pick<Take, Optional>>): Take {
  const row: Take = { id: newId("tk"), post: null, sourceTakeId: null, baseDims: null, sentPrompt: null, fps: 24, paramSig: null, workflowName: null, recipe: null, workflowGraph: null, ...input };
  getDb().insert(segmentTakes).values(row).run();
  return row;
}

/** Use a take for export: its output becomes the segment's (a stale re-roll error no longer applies). */
export function pickTake(segmentId: string, takeId: string): Segment | undefined {
  const t = getTake(takeId);
  if (!t || t.segmentId !== segmentId || !getSegment(segmentId)) return undefined;
  return updateSegment(segmentId, {
    takeId: t.id, outputFile: t.file, thumb: t.thumb, genRatio: t.genRatio, genRes: t.genRes, genDims: t.genDims, genSig: t.genSig,
    genPost: t.post, genBaseDims: t.baseDims, genFps: t.fps, error: null,
  });
}
