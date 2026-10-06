import type { Resource, Segment } from "@/lib/types";

export type PickResult = { patch?: Partial<Segment>; toast?: string; preview?: boolean };

/** Port of the design's pick(): what clicking a resource does for the current segment. */
/** `subjCount`: 全局主体 ticked for the segment, which share the 6 reference slots (design v15). */
export function pickPatch(seg: Segment, r: Resource, slot: "first" | "last" | null, lookup: (id: string) => Resource | undefined = () => undefined, subjCount = 0): PickResult {
  if (seg.mode === "text") return { preview: true };
  if (r.status !== "ready") return { toast: "资源仍在生成中" };
  if (seg.mode === "frames") {
    if (r.type !== "image") return { toast: "首尾帧仅支持图片" };
    const target = slot ?? (!seg.firstRes ? "first" : "last");
    return { patch: target === "first" ? { firstRes: r.id } : { lastRes: r.id }, toast: `${target === "first" ? "已设为首帧：" : "已设为尾帧："}${r.name}` };
  }
  if (seg.refs.includes(r.id)) return { patch: { refs: seg.refs.filter((x) => x !== r.id) } };
  if (seg.refs.length + subjCount >= 6) return { toast: "全局主体 + 片段素材最多 6 个" };
  if (r.type !== "image" && seg.refs.map(lookup).filter((x) => x?.type === r.type).length >= 3) return { toast: "最多引用 3 段视频、3 段音频" };
  return { patch: { refs: [...seg.refs, r.id] } };
}

export const effectivePrompt = (seg: Segment, rewriteOn = true): string => (rewriteOn && seg.rewrite?.use === "rw" && seg.rewrite.text.trim() ? seg.rewrite.text : seg.prompt);

export function cantGenerate(seg: Segment, rewriteOn = true, subjCount = 0): boolean {
  if (seg.status === "running") return true;
  if (seg.mode === "frames") return !seg.firstRes;
  if (seg.mode === "ref") return !seg.refs.length && !subjCount;
  return !effectivePrompt(seg, rewriteOn).trim();
}
