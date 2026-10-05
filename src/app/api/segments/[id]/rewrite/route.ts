import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { rewriteSegment } from "@/lib/rewrite";

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { model } = await readJson(req, z.object({ model: z.string().optional() }));
  return json({ segment: await rewriteSegment((await ctx.params).id, model) });
});
