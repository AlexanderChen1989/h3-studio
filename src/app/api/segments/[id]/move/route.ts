import { z } from "zod";
import { json, readJson, route, UserError } from "@/lib/http";
import { getSegment, moveSegment } from "@/lib/repo";

/** 前移 / 后移一位 (design 2026-10-25). */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { by } = await readJson(req, z.object({ by: z.union([z.literal(-1), z.literal(1)]) }));
  const id = (await ctx.params).id;
  if (!getSegment(id)) throw new UserError("片段不存在", 404);
  if (!moveSegment(id, by)) throw new UserError(by < 0 ? "已经是第一个片段" : "已经是最后一个片段");
  return json({ ok: true });
});
