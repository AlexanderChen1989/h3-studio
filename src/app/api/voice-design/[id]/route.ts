import { json, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

/** An AI 设计音色 job's state and, once it has finished, its candidates (audio, length, waveform). */
export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const job = repo.getJob((await ctx.params).id);
  if (!job || job.kind !== "voice_design") throw new UserError("设计任务不存在", 404);
  return json({ status: job.status, progress: job.progress, error: job.error, candidates: job.meta.candidates ?? [] });
});
