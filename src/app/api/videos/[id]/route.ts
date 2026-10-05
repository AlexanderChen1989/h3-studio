import { z } from "zod";
import { RATIOS, type Ratio, type Res } from "@/lib/dims";
import { json, readJson, route, UserError } from "@/lib/http";
import { removeVideo } from "@/lib/ops";
import { updateVideo } from "@/lib/repo";

type Ctx = { params: Promise<{ id: string }> };
const Patch = z.object({
  name: z.string().trim().min(1, "名称不能为空").max(60).optional(),
  ratio: z.enum(RATIOS.map((r) => r.r) as [string, ...string[]]).optional(),
  res: z.enum(["768P", "2K"]).optional(),
  packIds: z.array(z.string()).max(50).optional(),
});
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const p = await readJson(req, Patch);
  const video = updateVideo((await ctx.params).id, { ...p, ratio: p.ratio as Ratio | undefined, res: p.res as Res | undefined });
  if (!video) throw new UserError("视频不存在", 404);
  return json({ video });
});
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  await removeVideo((await ctx.params).id);
  return json({ ok: true });
});
