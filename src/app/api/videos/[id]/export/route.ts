import { z } from "zod";
import { startExport } from "@/lib/export";
import { json, readJson, route } from "@/lib/http";

const Body = z.object({
  segmentIds: z.array(z.string()).max(100), transition: z.enum(["none", "fade", "fadewhite"]),
  music: z.object({ resId: z.string(), volume: z.number().min(0.05).max(1) }).optional(),
});
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const b = await readJson(req, Body);
  return json({ export: await startExport((await ctx.params).id, b.segmentIds, b.transition, b.music) });
});
