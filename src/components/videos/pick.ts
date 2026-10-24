import type { Resource, Segment } from "@/lib/types";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";

export type PickResult = { patch?: Partial<Segment>; toast?: string; preview?: boolean };

/** Port of the design's pick(): what clicking a resource does for the current segment. */
/** `subjRes`: images of the video's 全局主体 (all of them in 引用 mode, design v27) — they share the MAX_REFS slots and cannot be picked again. */
/** `opensOnPrev`: continuesTake — the first frame is unused, so an unfocused click fills the last frame. */
export function pickPatch(seg: Segment, r: Resource, slot: "first" | "last" | null, lookup: (id: string) => Resource | undefined = () => undefined, subjRes: string[] = [], opensOnPrev = false): PickResult {
  if (seg.mode === "text") return { preview: true };
  if (r.status !== "ready") return { toast: "资源仍在生成中" };
  if (seg.mode === "frames") {
    if (r.type !== "image") return { toast: "首尾帧仅支持图片" };
    const target = slot ?? (!seg.firstRes && !opensOnPrev ? "first" : "last");
    return { patch: target === "first" ? { firstRes: r.id } : { lastRes: r.id }, toast: `${target === "first" ? "已设为首帧：" : "已设为尾帧："}${r.name}` };
  }
  if (seg.refs.includes(r.id)) return { patch: { refs: seg.refs.filter((x) => x !== r.id) } };
  const k = subjRes.indexOf(r.id);
  if (k >= 0) return { toast: `该图片已作为全局主体 @${k + 1} 使用，不能再作为片段素材` };
  if (seg.refs.length + subjRes.length >= MAX_REFS) return { toast: `MiniMax H3 最多 ${MAX_REFS} 个引用（全局主体 + 片段素材）` };
  // 音色 count as audio (design 2026-10-25): a 音色 among the references is the voice of someone off-screen.
  const isAudio = (x?: Resource) => x?.type === "audio" || x?.type === "voice";
  if (isAudio(r) && seg.refs.map(lookup).filter(isAudio).length >= 3) return { toast: "音频引用最多 3 段" };
  if (r.type === "video" && seg.refs.map(lookup).filter((x) => x?.type === "video").length >= 3) return { toast: "最多引用 3 段视频" };
  return { patch: { refs: [...seg.refs, r.id] } };
}

export const effectivePrompt = (seg: Segment, rewriteOn = true): string => (rewriteOn && seg.rewrite?.use === "rw" && seg.rewrite.text.trim() ? seg.rewrite.text : seg.prompt);

/** Whether generation pins the previous segment's take (as submit does): Motion on, not the first, and a finished take. */
export const continuesTake = (seg: Segment, index: number, prev: Segment | undefined): boolean =>
  index > 0 && seg.motion && prev?.status === "done" && !!prev.outputFile;

/**
 * Whether the segment lacks what generation needs; one already generating can queue another (as in ComfyUI).
 * `opensOnPrev`: continuesTake — in 首尾帧 the previous take's tail replaces the first frame.
 */
export function cantGenerate(seg: Segment, rewriteOn = true, subjCount = 0, opensOnPrev = false): boolean {
  if (seg.mode === "frames") return !seg.firstRes && !opensOnPrev;
  if (seg.mode === "ref") return !seg.refs.length && !subjCount;
  return !effectivePrompt(seg, rewriteOn).trim();
}
