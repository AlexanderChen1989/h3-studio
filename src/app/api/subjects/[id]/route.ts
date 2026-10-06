import { z } from "zod";
import { json, readJson, route, UserError } from "@/lib/http";
import { deleteSubject, updateSubject } from "@/lib/repo";

type Ctx = { params: Promise<{ id: string }> };
/** A subject is its image (no separate name since design v16); only this video's description is editable. */
const Patch = z.object({ description: z.string().max(2000).optional() });
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const subject = updateSubject((await ctx.params).id, await readJson(req, Patch));
  if (!subject) throw new UserError("主体不存在", 404);
  return json({ subject });
});
/** Also unticks the subject in every segment. */
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  deleteSubject((await ctx.params).id);
  return json({ ok: true });
});
