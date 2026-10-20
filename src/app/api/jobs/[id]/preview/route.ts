import { livePreview } from "@/lib/comfy/tracker";
import * as repo from "@/lib/repo";
import { route, UserError } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

/** Latest live preview of a running job (animated mp4 / webp or a jpeg), or 404 before the first frame. */
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  if (!repo.getJob(id)) throw new UserError("任务不存在", 404); // someone else's job
  const p = livePreview(id);
  if (!p) throw new UserError("暂无预览", 404);
  return new Response(new Uint8Array(p.data), { headers: { "content-type": p.mime, "cache-control": "no-store" } });
});
