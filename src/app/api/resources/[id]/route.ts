import { json, route } from "@/lib/http";
import { removeResource } from "@/lib/ops";

export const DELETE = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await removeResource((await ctx.params).id);
  return json({ ok: true });
});
