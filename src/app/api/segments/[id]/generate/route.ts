import { json, route } from "@/lib/http";
import { submitSegment } from "@/lib/jobs/submit";

export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  return json({ job: await submitSegment(id) });
});
