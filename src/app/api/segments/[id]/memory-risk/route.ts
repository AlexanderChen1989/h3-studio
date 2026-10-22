import { memoryRisk } from "@/lib/comfy/memory";
import { dimsLabel } from "@/lib/dims";
import { json, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";
import { finalDims } from "@/lib/video-settings";

/** 内存风险, asked before 生成: whether comparable segments took the machine near its RAM limit on the user's ComfyUI. */
export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const seg = repo.getSegment((await ctx.params).id);
  if (!seg) throw new UserError("片段不存在", 404);
  const video = repo.getVideo(seg.videoId)!;
  return json({ risk: memoryRisk(repo.currentConfig().comfyUrl, dimsLabel(finalDims(video.ratio, video.res, video.refine)), seg.durationSec) });
});
