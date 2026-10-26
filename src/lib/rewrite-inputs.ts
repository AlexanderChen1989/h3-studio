import type { Resource, Segment, SegmentMode } from "./types";

/** `voices`: 引用's audio references that are 音色 (a picture's or one of its own), each with its 音色 and description. */
type Inputs = { mode: SegmentMode; subjects?: string[]; refs?: string[]; first?: string | null; last?: string | null; cont?: true; voices?: string[]; prompt?: string; descs?: string[] };

/**
 * What an AI 改写 was written for: the mode and the media its text describes — the 全局主体 images and the segment's
 * references in 引用 (in @N order), the frames in 首尾帧. The rewrite spells each picture out, so with other media it
 * describes pictures generation no longer gets.
 */
/**
 * `continues`: the segment pins the previous take (Motion), so the rewrite opens on that take's closing shot (衔接).
 * `voices`: the 音色 it writes into the prompt, as `<reference id>:<音色 id>:<音色描述>` (refVoices); a 音色 or its
 * description changing makes the rewrite stale (design 2026-10-25). `prompt`: the 原文 it was written from (mobile
 * design 02, 2026-10-26), so editing the 原文 makes it stale too. `descs`: the pictures' descriptions it was written
 * with (pictureDescs, mobile round 3), so editing one makes it stale as well.
 */
export function rewriteInputs(seg: Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "prompt">, subjectResIds: string[], continues = false, voices: string[] = [], descs: string[] = []): string {
  const k: Inputs =
    seg.mode === "ref" ? { mode: "ref", subjects: subjectResIds, refs: seg.refs }
    : seg.mode === "frames" ? { mode: "frames", first: seg.firstRes, last: seg.lastRes }
    : { mode: "text" };
  if (continues) k.cont = true;
  if (seg.mode === "ref" && voices.length) k.voices = voices;
  k.prompt = seg.prompt.trim();
  if (descs.length) k.descs = descs;
  return JSON.stringify(k);
}

/**
 * The pictures whose descriptions an AI 改写 writes from — 引用's images, in @N order — as `<id>:<description>`.
 * 首尾帧 frames reach the LLM by name only (prepareRewrite), so their descriptions do not count.
 */
export function pictureDescs(seg: Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes">, res: (id: string) => Pick<Resource, "type" | "description"> | undefined): string[] {
  if (seg.mode !== "ref") return [];
  return seg.refs.flatMap((id) => {
    const r = res(id);
    return r?.type === "image" ? [`${id}:${r.description.trim()}`] : [];
  });
}

/**
 * 改写稿已过期: what changed since the rewrite was written; none for a rewrite made before its inputs were recorded.
 * 原文 and 图片描述 count only for rewrites that recorded them (from 2026-10-26 / round 3), so older ones do not all go
 * stale at once.
 */
export function rewriteChanges(seg: Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "prompt" | "rewrite">, subjectResIds: string[], continues = false, voices: string[] = [], descs: string[] = []): string[] {
  const was = seg.rewrite?.inputs;
  const now = rewriteInputs(seg, subjectResIds, continues, voices, descs);
  if (!was || was === now) return [];
  const a = JSON.parse(was) as Inputs, b = JSON.parse(now) as Inputs;
  if (a.mode !== b.mode) return ["模式"];
  const differ = (x: unknown, y: unknown) => JSON.stringify(x ?? null) !== JSON.stringify(y ?? null);
  return [
    differ(a.subjects, b.subjects) && "全局主体", differ(a.refs, b.refs) && "片段素材", differ(a.first, b.first) && "首帧", differ(a.last, b.last) && "尾帧",
    differ(a.cont, b.cont) && "衔接", differ(a.voices, b.voices) && "音色", a.prompt !== undefined && a.prompt !== b.prompt && "原文",
    a.mode === "ref" && a.descs !== undefined && differ(a.descs, b.descs) && "图片描述",
  ].filter((x): x is string => !!x);
}
