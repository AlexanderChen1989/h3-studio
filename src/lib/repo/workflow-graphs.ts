import { gunzipSync, gzipSync } from "node:zlib";
import { eq, sql } from "drizzle-orm";
import { getDb } from "../db";
import { workflowGraphs } from "../db/schema";

/** 工作流 (2026-10-28): the API graph a video job queued, kept gzipped in the database (no file per job). */
export function saveWorkflowGraph(jobId: string, graph: object): void {
  getDb().insert(workflowGraphs).values({ jobId, graph: gzipSync(JSON.stringify(graph)), createdAt: Date.now() }).onConflictDoNothing().run();
}
export function getWorkflowGraph(jobId: string): Record<string, unknown> | undefined {
  const r = getDb().select({ g: workflowGraphs.graph }).from(workflowGraphs).where(eq(workflowGraphs.jobId, jobId)).get();
  return r && JSON.parse(gunzipSync(r.g).toString("utf8"));
}
/** The id a take stores for its job's graph: the job id, or null when none was kept (jobs queued before 2026-10-28). */
export const workflowGraphFor = (jobId: string): string | null =>
  getDb().select({ id: workflowGraphs.jobId }).from(workflowGraphs).where(eq(workflowGraphs.jobId, jobId)).get()?.id ?? null;
/** Drops the graphs no take uses whose job is over: failed, cancelled, kept nothing, or every take of it deleted. */
export function pruneWorkflowGraphs(): number {
  return getDb().run(sql`DELETE FROM workflow_graphs
    WHERE job_id IN (SELECT id FROM jobs WHERE status IN ('success', 'error', 'cancelled'))
      AND job_id NOT IN (SELECT workflow_graph FROM segment_takes WHERE workflow_graph IS NOT NULL)`).changes;
}
