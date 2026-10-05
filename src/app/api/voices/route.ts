import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { createVoiceFromUpload } from "@/lib/ops";

const Body = z.object({ uploadId: z.string(), filename: z.string(), name: z.string().trim().min(1, "请填写音色名称").max(60), text: z.string().trim().min(1, "请填写语音对应文字").max(2000) });
export const POST = route(async (req: Request) => json({ voice: await createVoiceFromUpload(await readJson(req, Body)) }));
