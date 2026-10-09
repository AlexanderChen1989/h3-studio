import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { submitPost } from "@/lib/jobs/submit";
import { SeedVR2Schema } from "@/lib/video-settings";

const Body = z.object({ segmentIds: z.array(z.string()).max(100), sv: SeedVR2Schema });

/** 后处理 · SeedVR2 (design v24): upscale the take each chosen segment uses for export; results become new takes. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { segmentIds, sv } = await readJson(req, Body);
  return json({ jobs: await submitPost((await ctx.params).id, segmentIds, sv) });
});
