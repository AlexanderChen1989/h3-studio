import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "../db";
import { jobs } from "../db/schema";
import { newId } from "../ids";
import type { Job } from "../types";

export type NewJob = Omit<Job, "id" | "progress" | "error" | "createdAt" | "startedAt" | "finishedAt"> & { id?: string };
export const isActive = (j: Pick<Job, "status">): boolean => j.status === "queued" || j.status === "running";
export function createJob(input: NewJob): Job {
  const row: Job = { progress: 0, error: null, createdAt: Date.now(), startedAt: null, finishedAt: null, ...input, id: input.id ?? newId("jb") };
  getDb().insert(jobs).values(row).run();
  return row;
}
export const getJob = (id: string): Job | undefined => getDb().select().from(jobs).where(eq(jobs.id, id)).get();
export const getJobByPromptId = (pid: string): Job | undefined => getDb().select().from(jobs).where(eq(jobs.promptId, pid)).get();
export function updateJob(id: string, patch: Partial<Omit<Job, "id">>): Job | undefined {
  if (Object.keys(patch).length) getDb().update(jobs).set(patch).where(eq(jobs.id, id)).run();
  return getJob(id);
}
export const listActiveJobs = (): Job[] =>
  getDb().select().from(jobs).where(inArray(jobs.status, ["queued", "running"])).orderBy(asc(jobs.createdAt)).all();

/** Terminal (or any) transition that only applies while the job is still active; true if it applied. */
export function transitionJob(id: string, patch: Partial<Omit<Job, "id">>): boolean {
  return getDb().update(jobs).set(patch).where(and(eq(jobs.id, id), inArray(jobs.status, ["queued", "running"]))).run().changes === 1;
}
