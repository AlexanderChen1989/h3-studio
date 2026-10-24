import { json, route, UserError } from "@/lib/http";
import { duplicateSegment } from "@/lib/repo";

/** 复制片段 (design 2026-10-25): the copy, placed right after the segment. */
export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const segment = duplicateSegment((await ctx.params).id);
  if (!segment) throw new UserError("片段不存在", 404);
  return json({ segment });
});
