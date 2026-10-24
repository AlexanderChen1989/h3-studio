import type { Segment, SegmentMode } from "./types";

/**
 * `dlg`: the 对白 lines the rewrite writes as <d> (who：words), only when the segment has any; `voice`: "native" when H3
 * is to voice them (视频原生语音) rather than the dubbing.
 */
type Inputs = { mode: SegmentMode; subjects?: string[]; refs?: string[]; first?: string | null; last?: string | null; cont?: true; dlg?: string[]; voice?: "native" };

/**
 * What an AI 改写 was written for: the mode and the media its text describes — the 全局主体 images and the segment's
 * references in 引用 (in @N order), the frames in 首尾帧. The rewrite spells each picture out, so with other media it
 * describes pictures generation no longer gets.
 */
/** `continues`: the segment pins the previous take (Motion), so the rewrite opens on that take's closing shot (衔接). */
export function rewriteInputs(seg: Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "dlg" | "voiceSrc">, subjectResIds: string[], continues = false): string {
  const k: Inputs =
    seg.mode === "ref" ? { mode: "ref", subjects: subjectResIds, refs: seg.refs }
    : seg.mode === "frames" ? { mode: "frames", first: seg.firstRes, last: seg.lastRes }
    : { mode: "text" };
  if (continues) k.cont = true;
  if (seg.dlg?.length) k.dlg = seg.dlg.map((l) => `${l.who.trim()}：${l.text.trim()}`);
  if (seg.dlg?.length && seg.voiceSrc === "native") k.voice = "native";
  return JSON.stringify(k);
}

/** 改写稿已过期: what changed since the rewrite was written; none for a rewrite made before its inputs were recorded. */
export function rewriteChanges(seg: Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "rewrite" | "dlg" | "voiceSrc">, subjectResIds: string[], continues = false): string[] {
  const was = seg.rewrite?.inputs;
  const now = rewriteInputs(seg, subjectResIds, continues);
  if (!was || was === now) return [];
  const a = JSON.parse(was) as Inputs, b = JSON.parse(now) as Inputs;
  if (a.mode !== b.mode) return ["模式"];
  const differ = (x: unknown, y: unknown) => JSON.stringify(x ?? null) !== JSON.stringify(y ?? null);
  return [
    differ(a.subjects, b.subjects) && "全局主体", differ(a.refs, b.refs) && "片段素材", differ(a.first, b.first) && "首帧", differ(a.last, b.last) && "尾帧",
    differ(a.cont, b.cont) && "衔接", differ(a.dlg, b.dlg) && "对白", differ(a.voice, b.voice) && "对白来源",
  ].filter((x): x is string => !!x);
}
