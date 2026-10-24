import { z } from "zod";
import { isRes, RATIOS, type Ratio } from "@/lib/dims";
import { json, readJson, route, UserError } from "@/lib/http";
import { removeVideo } from "@/lib/ops";
import { getResource, getVideo, updateVideo } from "@/lib/repo";
import { MotionSchema, RefineSchema } from "@/lib/video-settings";

type Ctx = { params: Promise<{ id: string }> };
const Patch = z.object({
  name: z.string().trim().min(1, "名称不能为空").max(60).optional(),
  ratio: z.enum(RATIOS.map((r) => r.r) as [string, ...string[]]).optional(),
  res: z.string().refine(isRes, "分辨率须为 360P / 480P / 720P 或 0.10–0.98MP").optional(),
  packIds: z.array(z.string()).max(50).optional(),
  motion: MotionSchema.optional(),
  refine: RefineSchema.optional(),
  /** 角色音色 (design 2026-10-24): role → 音色 resource id, merged into the video's bindings; null unbinds the role. */
  voiceBind: z.record(z.string().trim().min(1).max(40), z.string().nullable()).optional(),
});
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const { voiceBind: changes, ...p } = await readJson(req, Patch);
  const id = (await ctx.params).id;
  const was = getVideo(id);
  if (!was) throw new UserError("视频不存在", 404);
  let voiceBind: Record<string, string> | undefined;
  if (changes) {
    voiceBind = { ...was.voiceBind };
    for (const [role, voiceId] of Object.entries(changes)) {
      if (voiceId === null) { delete voiceBind[role]; continue; }
      if (getResource(voiceId)?.type !== "voice") throw new UserError("只能绑定音色");
      voiceBind[role] = voiceId;
    }
  }
  const video = updateVideo(id, { ...p, ratio: p.ratio as Ratio | undefined, voiceBind });
  if (!video) throw new UserError("视频不存在", 404);
  return json({ video });
});
export const DELETE = route(async (_req: Request, ctx: Ctx) => {
  await removeVideo((await ctx.params).id);
  return json({ ok: true });
});
