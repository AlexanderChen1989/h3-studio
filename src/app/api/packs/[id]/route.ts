import { z } from "zod";
import { json, readJson, route, UserError } from "@/lib/http";
import { removePack } from "@/lib/ops";
import { updatePack } from "@/lib/repo";

type Ctx = { params: Promise<{ id: string }> };
const Patch = z.object({ name: z.string().trim().min(1, "名称不能为空").max(60).optional(), description: z.string().max(300).optional() });

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const pack = updatePack((await ctx.params).id, await readJson(req, Patch));
  if (!pack) throw new UserError("资源包不存在", 404);
  return json({ pack });
});
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  await removePack((await ctx.params).id);
  return json({ ok: true });
});
