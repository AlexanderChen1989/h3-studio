import { json, route } from "@/lib/http";
import { submitDialogue } from "@/lib/jobs/submit";

/** 合成对白 (design 2026-10-24): the lines in their roles' 音色, into the video's first pack; the segment keeps the audio. */
export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => json(await submitDialogue((await ctx.params).id)));
