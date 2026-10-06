import { z } from "zod";
import { describeSubject } from "@/lib/describe-subject";
import { json, readJson, route } from "@/lib/http";

/** AI 识图生成描述: overwrites the subject's identity notes. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { model } = await readJson(req, z.object({ model: z.string().max(100).optional() }));
  return json({ subject: await describeSubject((await ctx.params).id, model) });
});
