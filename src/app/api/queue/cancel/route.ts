import { z } from "zod";
import { cancelAll, cancelJob } from "@/lib/comfy/tracker";
import { json, readJson, route, UserError } from "@/lib/http";

export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ jobId: z.string().optional(), all: z.boolean().optional() }));
  if (b.all) await cancelAll();
  else if (b.jobId) await cancelJob(b.jobId);
  else throw new UserError("缺少 jobId");
  return json({ ok: true });
});
