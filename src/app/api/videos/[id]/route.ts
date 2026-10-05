import { z } from "zod";
import { isRes, RATIOS, type Ratio } from "@/lib/dims";
import { json, readJson, route, UserError } from "@/lib/http";
import { removeVideo } from "@/lib/ops";
import { updateVideo } from "@/lib/repo";
import { MotionSchema, RefineSchema } from "@/lib/video-settings";

type Ctx = { params: Promise<{ id: string }> };
const Patch = z.object({
  name: z.string().trim().min(1, "名称不能为空").max(60).optional(),
  ratio: z.enum(RATIOS.map((r) => r.r) as [string, ...string[]]).optional(),
  res: z.string().refine(isRes, "分辨率须为 360P / 480P / 720P 或 0.10–0.98MP").optional(),
  packIds: z.array(z.string()).max(50).optional(),
  motion: MotionSchema.optional(),
  refine: RefineSchema.optional(),
});
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const p = await readJson(req, Patch);
  const video = updateVideo((await ctx.params).id, { ...p, ratio: p.ratio as Ratio | undefined });
  if (!video) throw new UserError("视频不存在", 404);
  return json({ video });
});
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  await removeVideo((await ctx.params).id);
  return json({ ok: true });
});
