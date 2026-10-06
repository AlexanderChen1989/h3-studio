import { z } from "zod";
import { imageSize, ImageSizeSpecSchema, type ImageSizeSpec } from "@/lib/image-size";
import type { ImageModel } from "@/lib/labels";

export type Wf = "t2i" | "edit";
/** What the AI 生成图片 dialog reopens with: the last input, kept in this browser only (localStorage). */
export type ImageGenDraft = { wf: Wf; model: ImageModel; prompt: string; refs: string[]; count: 1 | 2 | 4; size: Record<Wf, ImageSizeSpec>; seed: string };

export const DRAFT_KEY = "image-gen";
export const DEFAULT_DRAFT: ImageGenDraft = {
  wf: "t2i", model: "qwen", prompt: "", refs: [], count: 1, seed: "",
  size: { t2i: { mode: "preset", ratio: "16:9", mp: 1 }, edit: { mode: "preset", ratio: "src", mp: 2 } },
};

const SizeSchema = ImageSizeSpecSchema.refine((s) => {
  try { imageSize(s, { width: 1024, height: 1024 }); return true; } catch { return false; }
});
const field = <T>(schema: z.ZodType<T>, v: unknown, fallback: T): T => {
  const r = schema.safeParse(v);
  return r.success ? r.data : fallback;
};
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** A stored draft, field by field: anything missing, from an older version or invalid falls back to the default. */
export function parseDraft(raw: unknown): ImageGenDraft {
  const o = obj(raw), size = obj(o.size), d = DEFAULT_DRAFT;
  return {
    wf: field(z.enum(["t2i", "edit"]), o.wf, d.wf),
    model: field(z.enum(["qwen", "krea"]), o.model, d.model),
    prompt: field(z.string().max(5000), o.prompt, d.prompt),
    refs: field(z.array(z.string()).max(3), o.refs, d.refs),
    count: field(z.union([z.literal(1), z.literal(2), z.literal(4)]), o.count, d.count),
    size: { t2i: field(SizeSchema, size.t2i, d.size.t2i), edit: field(SizeSchema, size.edit, d.size.edit) },
    seed: field(z.string().max(20), o.seed, d.seed),
  };
}
