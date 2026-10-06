import { z } from "zod";
import { describeResource } from "@/lib/describe-subject";
import { json, readJson, route } from "@/lib/http";

/** 图片描述 · AI 识图 (design v16): `hint` is what the box already says, used as requirements. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { hint, model } = await readJson(req, z.object({ hint: z.string().max(2000).default(""), model: z.string().max(100).optional() }));
  return json({ resource: await describeResource((await ctx.params).id, hint, model) });
});
