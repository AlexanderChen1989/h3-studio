import { z } from "zod";
import { json, readJson, route, UserError } from "@/lib/http";
import { removeResource } from "@/lib/ops";
import { updateResource } from "@/lib/repo";

type Ctx = { params: Promise<{ id: string }> };
/** 图片描述 (design v16), 音色描述 (design 2026-10-25). */
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const patch = await readJson(req, z.object({ description: z.string().max(2000) }));
  const resource = updateResource((await ctx.params).id, patch);
  if (!resource) throw new UserError("资源不存在", 404);
  return json({ resource });
});
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  await removeResource((await ctx.params).id);
  return json({ ok: true });
});
