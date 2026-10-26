import { z } from "zod";
import { currentUser } from "@/lib/auth/context";
import { cancelAll, cancelJob } from "@/lib/comfy/tracker";
import { json, readJson, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ jobId: z.string().optional(), all: z.boolean().optional(), mine: z.boolean().optional() }));
  // mine (员工移动端 round 3): only the caller's jobs, even for an admin viewing 全部.
  if (b.all) await cancelAll(undefined, b.mine ? currentUser().id : undefined);
  else if (b.jobId) {
    if (!repo.getJob(b.jobId)) throw new UserError("任务不存在", 404);
    await cancelJob(b.jobId);
  }
  else throw new UserError("缺少 jobId");
  return json({ ok: true });
});
