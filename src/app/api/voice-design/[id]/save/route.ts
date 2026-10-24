import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { saveDesignedVoice } from "@/lib/ops";

const Body = z.object({
  pick: z.enum(["A", "B", "C"]), name: z.string().trim().min(1, "请填写音色名称").max(60), packId: z.string(),
  /** 保存并绑定「角色」: the role of the video it was designed for. */
  bind: z.object({ videoId: z.string(), role: z.string().trim().min(1).max(40) }).optional(),
});
/** 保存到音色库: the chosen candidate as a 音色 of the pack. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  json({ resource: saveDesignedVoice((await ctx.params).id, await readJson(req, Body)) }));
