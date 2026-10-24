import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { submitPost } from "@/lib/jobs/submit";
import { RtxPostSchema, SeedVR2Schema } from "@/lib/video-settings";

const Body = z.object({ segmentIds: z.array(z.string()).max(100), sv: SeedVR2Schema.optional(), rtx: RtxPostSchema.optional(), interp: z.boolean().default(false) })
  .refine((b) => !(b.sv && b.rtx), "请选择一种放大：SeedVR2 或 RTX")
  .refine((b) => b.sv || b.rtx || b.interp, "请至少选择放大或插帧");

/**
 * 后处理 (design v24): SeedVR2 (`sv`) or RTX (`rtx`) upscale and/or 插帧 (`interp`, 24 → 48 fps) on the take each
 * chosen segment uses for export; results become new takes.
 */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { segmentIds, sv, rtx, interp } = await readJson(req, Body);
  return json({ jobs: await submitPost((await ctx.params).id, segmentIds, rtx ? { method: "rtx", ...rtx } : sv ?? null, { interp }) });
});
