import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { maybeUser } from "../auth/context";
import { getDb } from "../db";
import { jobs } from "../db/schema";
import { newId } from "../ids";
import { debugOn, dlog } from "../log";
import type { Job } from "../types";
import { visible } from "./access";

export type NewJob = Omit<Job, "id" | "progress" | "error" | "ownerId" | "comfyUrl" | "createdAt" | "startedAt" | "finishedAt"> & { id?: string; comfyUrl?: string | null };
export const isActive = (j: Pick<Job, "status">): boolean => j.status === "queued" || j.status === "running";
/** Jobs that ended (成功 / 失败 / 已终止) at `since` or later, latest first. */
export const listFinishedJobs = (since: number, limit: number): Job[] =>
  getDb().select().from(jobs).where(and(inArray(jobs.status, ["success", "error", "cancelled"]), gte(jobs.finishedAt, since))).orderBy(desc(jobs.finishedAt), desc(sql`rowid`)).limit(limit).all();
export function createJob(input: NewJob): Job {
  // ownerId is the submitter: their config, quota and usage (design v29).
  const row: Job = { progress: 0, error: null, ownerId: maybeUser()?.id ?? null, createdAt: Date.now(), startedAt: null, finishedAt: null, ...input, comfyUrl: input.comfyUrl ?? null, id: input.id ?? newId("jb") };
  getDb().insert(jobs).values(row).run();
  dlog("job", `${row.id} queued · ${row.kind} ${row.targetId} · ${row.workflowName} · prompt ${row.promptId}${row.remoteInputs.length ? ` · inputs ${row.remoteInputs.join(", ")}` : ""}`);
  if (row.meta.sentPrompt) dlog("job", `${row.id} sent prompt: ${JSON.stringify(row.meta.sentPrompt)}`);
  return row;
}
/** The job, if the signed-in user may see it (their own; any for an admin or the tracker). */
export function getJob(id: string): Job | undefined {
  const j = getDb().select().from(jobs).where(eq(jobs.id, id)).get();
  return j && visible(j.ownerId) ? j : undefined;
}
export const getJobByPromptId = (pid: string): Job | undefined => getDb().select().from(jobs).where(eq(jobs.promptId, pid)).get();
export function updateJob(id: string, patch: Partial<Omit<Job, "id">>): Job | undefined {
  if (Object.keys(patch).length) getDb().update(jobs).set(patch).where(eq(jobs.id, id)).run();
  return getJob(id);
}
/** Everyone's latest jobs of a kind, newest first (in writing order within a millisecond). */
export const recentJobs = (kind: Job["kind"], limit: number): Job[] =>
  getDb().select().from(jobs).where(eq(jobs.kind, kind)).orderBy(desc(jobs.createdAt), desc(sql`rowid`)).limit(limit).all();
export const listActiveJobs = (): Job[] =>
  getDb().select().from(jobs).where(inArray(jobs.status, ["queued", "running"])).orderBy(asc(jobs.createdAt)).all();

/** Terminal (or any) transition that only applies while the job is still active; true if it applied. */
export function transitionJob(id: string, patch: Partial<Omit<Job, "id">>): boolean {
  const applied = getDb().update(jobs).set(patch).where(and(eq(jobs.id, id), inArray(jobs.status, ["queued", "running"]))).run().changes === 1;
  if (applied && debugOn()) {
    const job = getJob(id)!;
    const took = job.finishedAt ? ` after ${((job.finishedAt - job.createdAt) / 1000).toFixed(1)}s` : "";
    dlog("job", `${id} ${job.status}${took}${patch.error ? `: ${patch.error}` : ""}`);
  }
  return applied;
}
