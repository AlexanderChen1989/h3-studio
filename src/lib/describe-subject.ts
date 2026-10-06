import { z } from "zod";
import { dataPath } from "./files";
import { UserError } from "./http";
import { chatJson } from "./llm";
import { visionJpeg } from "./media";
import * as repo from "./repo";
import type { Subject } from "./types";

const SYSTEM = `你是视频生成的主体身份分析助手。根据图片为指定主体写「身份保留要点」，供 MiniMax H3 在多个镜头中保持同一角色 / 道具。
写清能长期不变的特征：人物写性别年龄段、脸型五官、发型发色、服装配色与材质、标志性饰品；物件写轮廓比例、主色与材质、标志细节。
不写背景、姿势、表情、光线、镜头或动作，不猜测看不清的细节。用中文一到两句，不超过 120 字。
只返回 JSON：{"description":"身份保留要点"}`;
const Result = z.object({ description: z.string().trim().min(1).max(600) });

/** AI 识图生成描述 (design v15): the rewrite model looks at the subject image and writes its identity notes. */
export async function describeSubject(subjectId: string, modelName?: string): Promise<Subject> {
  const subject = repo.getSubject(subjectId);
  if (!subject) throw new UserError("主体不存在", 404);
  const r = repo.getResource(subject.resId);
  if (!r?.file || r.status !== "ready") throw new UserError("主体图片不可用");
  const settings = repo.getSettings();
  const model = settings.models.find((m) => m.name === (modelName || settings.rwModel)) ?? settings.models[0];
  if (!model) throw new UserError("请先在「全局设置 → 模型管理」中添加支持识图的模型");
  if (!model.key) throw new UserError(`模型 ${model.name} 未配置 API Key`);
  const jpeg = await visionJpeg(dataPath(r.file));
  let description: string;
  try {
    const out = await chatJson(model, [
      { role: "system", content: SYSTEM },
      { role: "user", content: [
        { type: "text", text: JSON.stringify({ subject: subject.name, file: r.name, task: "为这个主体写身份保留要点" }) },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } },
      ] },
    ], { timeoutMs: 90_000 });
    description = Result.parse(out).description;
  } catch (e) {
    throw new UserError(`${model.name} 识图失败：${(e as Error).message}`.slice(0, 400), 502);
  }
  return repo.updateSubject(subject.id, { description })!;
}
