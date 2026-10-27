import { z } from "zod";
import { dimsLabel } from "@/lib/dims";
import { IMAGE_MAX_MP, IMAGE_MP_LEVELS, IMAGE_PRESET_RATIOS, imageSize, size, type ImageSizeSpec } from "@/lib/image-size";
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

/** 尺寸 (像素数): the desktop MP levels plus 0.5 and 1.5 MP, 自定义像素数 (`cmp`) or 自定义宽 × 高 (`wh`, typed). */
export const AI_PX = [
  { v: "0.5", l: "0.5 MP · 快速" }, { v: "1", l: "1 MP · 标准" }, { v: "1.5", l: "1.5 MP" }, { v: "2", l: "2 MP · 高清" },
  { v: "2.4", l: "2.4 MP · 最高" }, { v: "cmp", l: "自定义像素数" }, { v: "wh", l: "自定义宽 × 高" },
] as const;
export type AiPx = (typeof AI_PX)[number]["v"];
export type AiDraft = {
  wf: "t2i" | "edit"; model: ImageModel; prompt: string; count: 1 | 2 | 4; ratio: string; px: AiPx; cmp: number; cw: string; ch: string;
  rand: boolean; seed: string; refs: string[]; packId: string;
};
/** The desktop's preset 比例; `src` (跟随原图) only when editing references. */
export const aiRatios = (wf: AiDraft["wf"]): readonly string[] => IMAGE_PRESET_RATIOS.filter((r) => wf === "edit" || r !== "src");

/** What AI 生成图片 reopens with, as the desktop dialog does: the last input, kept in this browser only. */
export const AI_DRAFT_KEY = "m-image-gen";
export const DEFAULT_AI: AiDraft = { wf: "t2i", model: "qwen", prompt: "", count: 1, ratio: "16:9", px: "1", cmp: 2, cw: "1280", ch: "720", rand: true, seed: "", refs: [], packId: "" };
const keep = <T>(schema: z.ZodType<T>, v: unknown, fallback: T): T => {
  const r = schema.safeParse(v);
  return r.success ? r.data : fallback;
};
/** A stored draft, field by field: anything missing, from an older version or invalid falls back to the default. */
export function parseAiDraft(raw: unknown): AiDraft {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}, d = DEFAULT_AI;
  const wf = keep(z.enum(["t2i", "edit"]), o.wf, d.wf);
  const ratio = keep(z.enum(IMAGE_PRESET_RATIOS), o.ratio, d.ratio);
  const side = z.string().regex(/^\d{0,5}$/);
  return {
    wf, model: keep(z.custom<ImageModel>((v) => IMAGE_MODELS.some((m) => m.v === v)), o.model, d.model),
    prompt: keep(z.string().max(5000), o.prompt, d.prompt), count: keep(z.union([z.literal(1), z.literal(2), z.literal(4)]), o.count, d.count),
    ratio: wf === "t2i" && ratio === "src" ? "16:9" : ratio, px: keep(z.custom<AiPx>((v) => AI_PX.some((x) => x.v === v)), o.px, d.px),
    cmp: keep(z.number().min(0.5).max(IMAGE_MAX_MP), o.cmp, d.cmp), cw: keep(side, o.cw, d.cw), ch: keep(side, o.ch, d.ch),
    rand: keep(z.boolean(), o.rand, d.rand), seed: keep(z.string().regex(/^\d{0,20}$/), o.seed, d.seed),
    refs: keep(z.array(z.string()).max(3), o.refs, d.refs), packId: keep(z.string(), o.packId, d.packId),
  };
}

/** 比例 and 尺寸 as the server's size spec: `src` follows reference @1 (unless 自定义宽 × 高); 0.5 / 1.5 MP are pixel counts. */
export function aiSize(d: AiDraft): ImageSizeSpec {
  if (d.px === "wh") return size({ sm: "wh", ratio: d.ratio, cw: Number(d.cw), ch: Number(d.ch) });
  if (d.px === "cmp") return size({ sm: "cmp", ratio: d.ratio, cmp: d.cmp });
  const mp = Number(d.px);
  return (IMAGE_MP_LEVELS as readonly number[]).includes(mp) ? size({ sm: "mp", ratio: d.ratio, mp }) : size({ sm: "cmp", ratio: d.ratio, cmp: mp });
}
const follows = (d: AiDraft) => d.ratio === "src" && d.px !== "wh";
/** Why the chosen size cannot be made (a typed 宽 × 高 out of range); following reference @1 is sized by the server. */
export function aiSizeError(d: AiDraft): string | null {
  if (follows(d)) return null;
  try { imageSize(aiSize(d)); return null; } catch (e) { return (e as Error).message; }
}
export const aiSizeLabel = (d: AiDraft): string => (follows(d) ? "跟随第 1 张参考图" : aiSizeError(d) ? "—" : dimsLabel(imageSize(aiSize(d))));

/** Why 生成 is not possible yet (design ai.inv). */
export function aiIssue(d: AiDraft, left: number): string | null {
  if (!d.prompt.trim()) return d.wf === "edit" ? "先写编辑指令" : "先写提示词";
  if (d.wf === "edit" && !d.refs.length) return "引用编辑需要至少 1 张参考图";
  return aiSizeError(d) ?? (d.count > left ? "本月图片额度不足" : null);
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
