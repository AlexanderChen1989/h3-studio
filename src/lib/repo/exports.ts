import { desc, eq } from "drizzle-orm";
import { getDb } from "../db";
import { exportRuns } from "../db/schema";
import type { ExportRun } from "../types";
import { visible } from "./access";
import { getVideoOwner } from "./ownership";

export function createExport(input: Omit<ExportRun, "createdAt" | "error">): ExportRun {
  const row: ExportRun = { ...input, error: null, createdAt: Date.now() };
  getDb().insert(exportRuns).values(row).run();
  return row;
}
/** The export, if the signed-in user may open its video. */
export function getExport(id: string): ExportRun | undefined {
  const e = getDb().select().from(exportRuns).where(eq(exportRuns.id, id)).get();
  return e && visible(getVideoOwner(e.videoId)) ? e : undefined;
}
export function updateExport(id: string, patch: Partial<Omit<ExportRun, "id">>): void {
  getDb().update(exportRuns).set(patch).where(eq(exportRuns.id, id)).run();
}
/** Latest export per video (running or finished). */
export function listRecentExports(): ExportRun[] {
  const seen = new Set<string>();
  return getDb().select().from(exportRuns).orderBy(desc(exportRuns.createdAt)).all().filter((e) => {
    if (seen.has(e.videoId)) return false;
    seen.add(e.videoId);
    return true;
  });
}

/** Exports cannot survive a server restart (ffmpeg ran in-process); mark leftovers failed. */
export function failRunningExports(message: string): number {
  return getDb().update(exportRuns).set({ status: "failed", error: message }).where(eq(exportRuns.status, "running")).run().changes;
}
