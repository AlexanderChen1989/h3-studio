import { json, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";
import { extractSegmentDialogue } from "@/lib/rewrite";

/** 仅抽离对白 (design 2026-10-24): the prompt's quoted lines become the segment's 对白; roles named like a 音色 are bound. */
export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const seg = repo.getSegment((await ctx.params).id);
  if (!seg) throw new UserError("片段不存在", 404);
  const segment = extractSegmentDialogue(seg);
  return json({ segment, video: repo.getVideo(segment.videoId), found: segment !== seg });
});
