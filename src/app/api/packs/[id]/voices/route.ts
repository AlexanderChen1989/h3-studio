import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { createVoiceFromUpload } from "@/lib/ops";

const Body = z.object({
  uploadId: z.string(), filename: z.string().min(1).max(255),
  name: z.string().trim().min(1, "请填写音色名称").max(60), text: z.string().trim().min(1, "请填写语音对应文字").max(2000),
  lang: z.enum(["中文普通话", "粤语", "English"]).optional(),
});
/** 上传音色 (design 2026-10-24): a reference clip and its exact transcript, saved as a 音色 resource of the pack. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  json({ resource: await createVoiceFromUpload((await ctx.params).id, await readJson(req, Body)) }));
