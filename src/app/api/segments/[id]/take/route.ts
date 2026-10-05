import { z } from "zod";
import { json, readJson, route, UserError } from "@/lib/http";
import { pickTake } from "@/lib/repo";

/** 历史片段: use one of the segment's takes for export (用于拼接 / 设为拼接版本). */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { takeId } = await readJson(req, z.object({ takeId: z.string() }));
  const segment = pickTake((await ctx.params).id, takeId);
  if (!segment) throw new UserError("版本不存在", 404);
  return json({ segment });
});
