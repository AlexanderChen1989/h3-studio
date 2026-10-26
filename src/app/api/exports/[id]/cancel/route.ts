import { cancelExport } from "@/lib/export";
import { json, route } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** 取消导出 (员工移动端 round 3): stops a running export of a video you can see. */
export const POST = route(async (_req: Request, ctx: Ctx) => {
  cancelExport((await ctx.params).id);
  return json({ ok: true });
});
