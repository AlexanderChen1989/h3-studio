import { dimsLabel } from "@/lib/dims";
import { imageSize, size, type ImageSizeSpec } from "@/lib/image-size";
import { IMAGE_MODELS, SOURCE_LABEL, type ImageModel } from "@/lib/labels";
import { featureOn, type Features } from "@/lib/recipes";
import type { ActiveJob, Pack, Resource, ResourceSource, User } from "@/lib/types";

/**
 * What the phone's AI 生成图片, AI 设计音色, 上传音色, FaceSwap and 资源包 tools derive (员工移动端 round 3, design
 * 2026-10-27). The server checks the same; these give the design's words before anything is sent.
 */

/** 本月图片额度 left: used, and my images still generating (each one is held until it lands). */
export function imageLeft(me: Pick<User, "id" | "quotaImages">, usedImages: number, jobs: Pick<ActiveJob, "ownerId" | "kind">[]): number {
  const held = jobs.filter((j) => j.ownerId === me.id && j.kind === "image").length;
  return Math.max(0, me.quotaImages - usedImages - held);
}

export type AiDraft = {
  wf: "t2i" | "edit"; model: ImageModel; prompt: string; count: 1 | 2 | 4; ratio: string; mp: 0.5 | 1 | 2;
  rand: boolean; seed: string; refs: string[]; packId: string;
};
export const AI_RATIOS = { t2i: ["16:9", "9:16", "4:3", "1:1"], edit: ["跟随原图", "16:9", "9:16", "1:1"] } as const;

/** 比例 and 像素数 as the server's size spec: 跟随原图 follows reference @1; 0.5 MP is a custom pixel count. */
export function aiSize(d: AiDraft): ImageSizeSpec {
  const ratio = d.ratio === "跟随原图" ? "src" : d.ratio;
  return d.mp === 0.5 ? size({ sm: "cmp", ratio, cmp: 0.5 }) : size({ sm: "mp", ratio, mp: d.mp });
}
export const aiSizeLabel = (d: AiDraft): string => (d.ratio === "跟随原图" ? "跟随第 1 张参考图" : dimsLabel(imageSize(aiSize(d))));

/** Why 生成 is not possible yet (design ai.inv). */
export function aiIssue(d: AiDraft, left: number): string | null {
  if (!d.prompt.trim()) return d.wf === "edit" ? "先写编辑指令" : "先写提示词";
  if (d.wf === "edit" && !d.refs.length) return "引用编辑需要至少 1 张参考图";
  return d.count > left ? "本月图片额度不足" : null;
}

/** The text-to-image models this person may use (功能开关 krea / moss). */
export const aiModels = (c: { features: Features }) => IMAGE_MODELS.filter((m) => m.v === "qwen" || featureOn(c, m.v));

/** POST /api/generate/image: 引用编辑 is Qwen only; a seed only when not random. */
export function aiBody(d: AiDraft): Record<string, unknown> {
  const seed = !d.rand && /^\d+$/.test(d.seed) ? Number(d.seed) : null;
  return {
    packId: d.packId, workflow: d.wf, model: d.wf === "edit" ? "qwen" : d.model, refIds: d.wf === "edit" ? d.refs : [],
    prompt: d.prompt.trim(), count: d.count, size: aiSize(d), ...(seed ? { seed } : {}),
  };
}

export const VOICE_LANGS = ["中文普通话", "粤语", "English"] as const;
/** What the AI 设计音色 candidates were made from (closure 08: changed since → 候选已过期). */
export const designKey = (desc: string, text: string, lang: string): string => `${desc.trim()}|${text}|${lang}`;
/** A 音色's name without a trailing 「 · 」 (the bound picture's label is filled in as 「阿离 · 」). */
export const voiceName = (name: string): string => name.trim().replace(/\s*·\s*$/, "");

/** What is missing before 保存音色 (design vz.inv / vu.inv). */
export function voiceIssue(o: { kind: "design" | "upload"; desc: string; name: string; hasFile?: boolean; cands?: boolean; pick?: string | null }): string | null {
  if (o.kind === "design") {
    if (!o.desc.trim()) return "音色描述不能为空";
    if (!o.cands) return "先生成候选并试听";
    if (!o.pick) return "选择一个候选";
    return voiceName(o.name) ? null : "填写音色名称";
  }
  if (!o.hasFile) return "选择一段参考音频";
  if (!voiceName(o.name)) return "填写音色名称";
  return o.desc.trim() ? null : "音色描述不能为空";
}

/** 来源筛选: the sources a pack holds, in label order. */
export function packSources(res: Pick<Resource, "source">[]): ResourceSource[] {
  return (Object.keys(SOURCE_LABEL) as ResourceSource[]).filter((k) => res.some((r) => r.source === k));
}

/** 新建资源包 (design np.invL). */
export function newPackIssue(name: string, packs: Pick<Pack, "name">[]): string | null {
  if (!name.trim()) return "填写名称后才能创建";
  return packs.some((p) => p.name === name.trim()) ? "已有同名资源包" : null;
}

export type FsPicks = { face: string | null; body: string | null; slot: "face" | "body" };
/**
 * FaceSwap (design fs pool pick): the image goes into the slot in focus; taking the other slot's image empties that
 * one; while the other slot is still empty, focus moves to it.
 */
export function fsNext(s: FsPicks, id: string): FsPicks {
  const other = s.slot === "face" ? "body" : "face";
  const next: FsPicks = { ...s, [s.slot]: id };
  if (s[other] === id) next[other] = null;
  else if (!s[other]) next.slot = other;
  return next;
}

/** 全选 / 全不选 over `ids`: all checked → all unchecked, else all checked; others keep their state. */
export function toggleAll(ids: string[], sel: Record<string, boolean>): Record<string, boolean> {
  const all = ids.length > 0 && ids.every((id) => sel[id]);
  return { ...sel, ...Object.fromEntries(ids.map((id) => [id, !all])) };
}
