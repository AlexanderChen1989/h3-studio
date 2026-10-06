import { z } from "zod";
import { describeSubject } from "@/lib/describe-subject";
import { json, readJson, route } from "@/lib/http";

/** 全局主体 · AI 识图: regenerates this video's description only; `hint` is the box's current text. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { hint, model } = await readJson(req, z.object({ hint: z.string().max(2000).default(""), model: z.string().max(100).optional() }));
  return json({ subject: await describeSubject((await ctx.params).id, hint, model) });
});
