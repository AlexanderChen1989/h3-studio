import { z } from "zod";
import { dataPath } from "./files";
import { UserError } from "./http";
import { chatJson } from "./llm";
import { visionJpeg } from "./media";
import * as repo from "./repo";
import type { Resource, Subject } from "./types";

const SYSTEM = `你是视频生成的主体身份分析助手。根据图片写「身份保留要点」，供 MiniMax H3 在多个镜头中保持同一角色 / 道具。
写清能长期不变的特征：人物写性别年龄段、脸型五官、发型发色、服装配色与材质、标志性饰品；物件写轮廓比例、主色与材质、标志细节；图片上可见的文字和品牌照原文写出。
主体是人物或物件时不写背景、姿势、表情、光线、镜头或动作；图片本身是场景或环境（街道、房间、风景等）时，改为写它的布局、主要物件、材质与配色、标志性地标。不猜测看不清的细节。用中文写成一个以主体类别开头的名词短语，特征之间用逗号分隔，不超过 120 字；不要用冒号，不要写「名称：」前缀或分点列表（AI 改写会把它译成 H3 的「<Subject N> is the … with …」）。
用户消息里的 requirements 是用户在输入框里已写的内容：非空时把它当作要求和要点，结合图片校正、补充后输出新的完整描述（覆盖原文）；为空时直接根据图片描述。
只返回 JSON：{"description":"身份保留要点"}`;
const Result = z.object({ description: z.string().trim().min(1).max(600) });
/** Colons would read as label separators inside H3 subject definitions; keep the phrase comma-separated. */
const noColons = (s: string): string => s.replace(/\s*[:：]\s*/g, /[\u3400-\u9fff]/.test(s) ? "，" : ", ").replace(/^[，,\s]+|[，,\s]+$/g, "");

/** Vision call shared by 图片描述 and 全局主体: the rewrite model looks at the image (≤ 768 px JPEG). */
async function describeImage(r: Resource, hint: string, modelName?: string): Promise<string> {
  if (r.type !== "image" || !r.file || r.status !== "ready") throw new UserError("图片不可用");
  const settings = repo.currentConfig();
  const model = settings.models.find((m) => m.name === (modelName || settings.rwModel)) ?? settings.models[0];
  if (!model) throw new UserError("还没有可用的识图模型，请管理员在后台「配置管理 → 模型管理」中添加");
  if (!model.key) throw new UserError(`模型 ${model.name} 未配置 API Key`);
  const jpeg = await visionJpeg(dataPath(r.file));
  try {
    const out = await chatJson(model, [
      { role: "system", content: SYSTEM },
      { role: "user", content: [
        { type: "text", text: JSON.stringify({ file: r.name, requirements: hint.trim(), task: "为图片中的主体写身份保留要点" }) },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } },
      ] },
    ], { timeoutMs: 90_000 });
    return noColons(Result.parse(out).description);
  } catch (e) {
    throw new UserError(`${model.name} 识图失败：${(e as Error).message}`.slice(0, 400), 502);
  }
}

/** AI 改写 needs every picture as text: describe a resource that has none, once, and keep it on the resource. */
export async function fillResourceDescription(r: Resource, modelName?: string): Promise<string> {
  if (r.description.trim()) return r.description;
  const description = await describeImage(r, "", modelName);
  repo.updateResource(r.id, { description });
  return description;
}

/** 图片描述 (design v16): saved on the resource; text already in the box is used as requirements. */
export async function describeResource(resId: string, hint = "", modelName?: string): Promise<Resource> {
  const r = repo.getResource(resId);
  if (!r) throw new UserError("资源不存在", 404);
  const description = await describeImage(r, hint, modelName);
  return repo.updateResource(r.id, { description })!;
}

/** 全局主体: regenerates this video's copy only (the resource keeps its own description). */
export async function describeSubject(subjectId: string, hint = "", modelName?: string): Promise<Subject> {
  const subject = repo.getSubject(subjectId);
  if (!subject) throw new UserError("主体不存在", 404);
  const r = repo.getResource(subject.resId);
  if (!r) throw new UserError("主体图片不可用");
  const description = await describeImage(r, hint, modelName);
  return repo.updateSubject(subject.id, { description })!;
}
