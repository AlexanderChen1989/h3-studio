import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { rewriteInstruction, rewriteSegment } from "@/lib/rewrite";

type Ctx = { params: Promise<{ id: string }> };
export const POST = route(async (req: Request, ctx: Ctx) => {
  // extractDialogue: 改写时自动抽离对白 (design 2026-10-24), on unless the user turned it off.
  const { model, extractDialogue } = await readJson(req, z.object({ model: z.string().optional(), extractDialogue: z.boolean().default(true) }));
  return json({ segment: await rewriteSegment((await ctx.params).id, model, { extractDialogue }) });
});
/** 复制改写指令 (design v21): the rewrite rules and input as text for any LLM; no model is called. */
export const GET = route(async (_req: Request, ctx: Ctx) => json({ instruction: await rewriteInstruction((await ctx.params).id) }));
