import { z } from "zod";
import { EMOTIONS, PACES } from "@/lib/dialogue";
import { SEG_MAX_SEC, SEG_MIN_SEC } from "@/lib/dims";
import { json, readJson, route } from "@/lib/http";
import { patchSegment, removeSegment } from "@/lib/ops";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";

type Ctx = { params: Promise<{ id: string }> };
const DUR_RANGE = `时长 ${SEG_MIN_SEC}–${SEG_MAX_SEC} 秒`;
const Patch = z.object({
  name: z.string().trim().min(1, "名称不能为空").max(60).optional(),
  mode: z.enum(["text", "frames", "ref"]).optional(),
  model: z.enum(["standard", "turbo", "fast"]).optional(),
  durationSec: z.number().int().min(SEG_MIN_SEC, DUR_RANGE).max(SEG_MAX_SEC, DUR_RANGE).optional(),
  prompt: z.string().max(16000).optional(),
  rewrite: z.object({ text: z.string().max(24000), model: z.string(), meta: z.string(), warnings: z.array(z.string()), use: z.enum(["orig", "rw"]), inputs: z.string().optional() }).nullable().optional(),
  firstRes: z.string().nullable().optional(),
  lastRes: z.string().nullable().optional(),
  refs: z.array(z.string()).max(MAX_REFS, `MiniMax H3 最多 ${MAX_REFS} 个引用`).optional(),
  faceFix: z.boolean().optional(),
  sharpen: z.boolean().optional(),
  motion: z.boolean().optional(),
  /** 对白 · TTS (design 2026-10-24): the lines as edited in the 对白 panel, with each one's 情绪 and 语速. */
  dlg: z.array(z.object({
    id: z.string().max(40), who: z.string().max(40), text: z.string().max(500),
    emo: z.enum(EMOTIONS).optional(), pace: z.enum(PACES).optional(), by: z.enum(["ai", "user"]).optional(),
  })).max(60, "对白最多 60 句").optional(),
  /** 对白来源: TTS 配音, or 视频原生语音 (H3 voices the lines itself). */
  voiceSrc: z.enum(["tts", "native"]).optional(),
  /** 改写结果 box and 生成使用 / 采用 (design v21): merged onto the stored rewrite, so these saves can land in any order. */
  rewriteText: z.string().max(24000).optional(),
  rewriteUse: z.enum(["orig", "rw"]).optional(),
  /** 采用 / 仍用当前改写稿: take the rewrite as written for the current materials (clears 改写稿已过期). */
  rewriteCurrent: z.literal(true).optional(),
});
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const { rewriteText, rewriteUse, rewriteCurrent, ...patch } = await readJson(req, Patch);
  return json({ segment: patchSegment((await ctx.params).id, patch, { rewriteText, rewriteUse, rewriteCurrent }) });
});
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  await removeSegment((await ctx.params).id);
  return json({ ok: true });
});
