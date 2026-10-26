import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { createVoiceFromUpload } from "@/lib/ops";

const Body = z.object({
  uploadId: z.string(), filename: z.string().min(1).max(255),
  name: z.string().trim().min(1, "请填写音色名称").max(60),
  /** 音色描述 (design 2026-10-25): written into H3 prompts with the clip; required. */
  desc: z.string().trim().min(1, "请填写音色描述").max(500),
  text: z.string().trim().max(2000).optional(),
  lang: z.enum(["中文普通话", "粤语", "English"]).optional(),
  /** 手机录制: recorded on the phone's page (round 3). */
  source: z.enum(["upload", "record"]).optional(),
});
/** 上传音色 (design 2026-10-25): a reference clip, its 音色描述 and optionally its words, saved as a 音色 of the pack. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  json({ resource: await createVoiceFromUpload((await ctx.params).id, await readJson(req, Body)) }));
