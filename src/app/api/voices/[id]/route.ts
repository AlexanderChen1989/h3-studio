import { json, route } from "@/lib/http";
import { removeVoice } from "@/lib/ops";

export const DELETE = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  removeVoice((await ctx.params).id);
  return json({ ok: true });
});
