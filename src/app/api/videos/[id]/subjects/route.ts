import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { addSubject } from "@/lib/ops";

/** 全局主体: add an image resource as a subject of this video. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { resId } = await readJson(req, z.object({ resId: z.string() }));
  return json({ subject: addSubject((await ctx.params).id, resId) });
});
