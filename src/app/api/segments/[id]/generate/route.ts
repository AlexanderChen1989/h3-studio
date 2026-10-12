import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { submitSegment } from "@/lib/jobs/submit";

/** `prompt: "orig"`: 用原始提示词生成 — this once, without the rewrite (e.g. one written for other materials). */
const Body = z.object({ prompt: z.literal("orig").optional() });
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { prompt } = await readJson(req, Body);
  return json({ job: await submitSegment(id, undefined, { prompt }) });
});
