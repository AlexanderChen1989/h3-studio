import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { submitPost } from "@/lib/jobs/submit";
import { RtxPostSchema, SeedVR2Schema } from "@/lib/video-settings";

const Body = z.object({ segmentIds: z.array(z.string()).max(100), sv: SeedVR2Schema.optional(), rtx: RtxPostSchema.optional() })
  .refine((b) => !!b.sv !== !!b.rtx, "请选择一种后处理：SeedVR2 或 RTX");

/** 后处理 (design v24): SeedVR2 (`sv`) or RTX (`rtx`) on the take each chosen segment uses for export; results become new takes. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { segmentIds, sv, rtx } = await readJson(req, Body);
  return json({ jobs: await submitPost((await ctx.params).id, segmentIds, rtx ? { method: "rtx", ...rtx } : sv!) });
});
