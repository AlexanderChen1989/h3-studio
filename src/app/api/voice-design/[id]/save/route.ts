import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { saveDesignedVoice } from "@/lib/ops";

const Body = z.object({
  pick: z.enum(["A", "B", "C"]), name: z.string().trim().min(1, "请填写音色名称").max(60), packId: z.string(),
  /** 音色描述: written into H3 prompts; starts as the design description. */
  desc: z.string().trim().min(1, "音色描述不能为空").max(500),
  /** Designed from a 引用 picture: that picture then speaks with it (图片音色). */
  bind: z.object({ segmentId: z.string(), resId: z.string() }).optional(),
});
/** 保存到音色库: the chosen candidate as a 音色 of the pack. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  json({ resource: saveDesignedVoice((await ctx.params).id, await readJson(req, Body)) }));
