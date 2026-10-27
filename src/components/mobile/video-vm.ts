import { dimsLabel, parseDims, type Dims } from "@/lib/dims";
import type { Transition } from "@/lib/export";
import { MODE_LABEL, MODEL_LABEL } from "@/lib/labels";
import { paramSig } from "@/lib/param-sig";
import { takeWorkflowUrl } from "@/lib/urls";
import type { ActiveJob, Segment, Take, Video } from "@/lib/types";
import { defaultPostScale, postSizeLevel, scaleDims, segSig } from "@/lib/video-settings";
import { effectivePrompt } from "../videos/pick";
import { outputLabel, segIndex, staleReason, takeHistory, takeTime } from "../vm";

/**
 * What the phone's 输出设置, 导出拼接, 历史版本 and 后处理 sheets derive (员工移动端 round 3, design 2026-10-27). The
 * server's rules are the desktop's (staleReason, exportCheck, takes); this adds the design's grouping and words.
 */

const TRANSITION_SEC = 0.5;
const segTakes = (takes: Take[], segId: string) => takes.filter((t) => t.segmentId === segId);

/** The take used for export (the picked one, else the latest) and its vN. */
export function pickedTake(seg: Segment, takes: Take[]): { take: Take; label: string } | null {
  const row = takeHistory(segTakes(takes, seg.id), seg).rows.find((r) => r.picked);
  return row ? { take: row.take, label: row.label } : null;
}

/**
 * 已完成 · 已修改 (design GSIG): the picked take was generated from other parameters than the segment has now.
 * `rwStale`: the 改写稿 in use is outdated — 生成 would ask, and 改用原文生成 makes a take from the 原文, which is
 * then just as current.
 */
export function segModified(seg: Segment, takes: Take[], rewriteOn: boolean, rwStale = false): boolean {
  const sig = seg.status === "done" ? pickedTake(seg, takes)?.take.paramSig : null;
  if (!sig || sig === paramSig(seg, effectivePrompt(seg, rewriteOn))) return false;
  return !(rwStale && sig === paramSig(seg, seg.prompt));
}

/** 闭环 04: why the take cannot be stitched — another size (old → new), or other Motion / Refine (or a moved segment). */
export function badText(seg: Segment, video: Video, index: number): string | null {
  const why = staleReason(seg, video, index);
  if (why === "dims") return `拼接版本是 ${seg.genBaseDims ?? seg.genDims}，视频当前是 ${outputLabel(video)}，导出前需要重新生成。`;
  return why ? "拼接版本的 Motion / Refine 与视频当前设置不同（片段顺序变化也会影响衔接），导出前需要重新生成。" : null;
}

/**
 * 输出设置 (closures 02 / 03): the finished segments that no longer match and their seconds (按当前设置重新生成), and
 * how many are generating with settings that will not match either. `segs`: the video's, in order.
 */
export function specView(video: Video, segs: Segment[], jobs: ActiveJob[]): { offIds: string[]; offSec: number; runOff: number } {
  const off = segs.filter((s, i) => staleReason(s, video, i));
  const runOff = segs.filter((s, i) => jobs.some((j) => j.kind === "segment" && j.targetId === s.id
    && ((!!j.meta.genDims && j.meta.genDims !== outputLabel(video)) || (!!j.meta.genSig && j.meta.genSig !== segSig(video, s, i))))).length;
  return { offIds: off.map((s) => s.id), offSec: off.reduce((a, s) => a + s.durationSec, 0), runOff };
}

const finished = (s: Segment) => s.status === "done" && !!s.outputFile;

/** 导出 starts with the finished segments that still match the video checked. */
export function exportDefaults(video: Video, segs: Segment[]): Record<string, boolean> {
  return Object.fromEntries(segs.flatMap((s, i) => (finished(s) && !staleReason(s, video, i) ? [[s.id, true]] : [])));
}

export type ExportRow = { id: string; idx: string; name: string; done: boolean; on: boolean; bad: boolean; note: string; danger: boolean };
/**
 * 导出拼接 (design ex): the segments in the chosen order (new ones at the end) with a checkbox and a note; what will
 * be stitched; what stops it. Lengths are the takes' (a 时长 edited since does not change the take).
 */
export function exportView(o: { video: Video; segs: Segment[]; takes: Take[]; order: string[]; sel: Record<string, boolean>; transition: Transition; rewriteOn: boolean; rwStale?: (s: Segment) => boolean }) {
  const { video, segs, takes, sel } = o;
  const order = [...o.order.filter((id) => segs.some((s) => s.id === id)), ...segs.filter((s) => !o.order.includes(s.id)).map((s) => s.id)];
  const info = new Map(segs.map((s, i) => {
    const pk = pickedTake(s, takes);
    const ok = finished(s);
    return [s.id, { s, i, ok, bad: ok && !!staleReason(s, video, i), mod: ok && segModified(s, takes, o.rewriteOn, o.rwStale?.(s)), pk, sec: pk?.take.durationSec ?? s.durationSec }];
  }));
  const rows: ExportRow[] = order.map((id) => {
    const x = info.get(id)!;
    const note = !x.ok ? (x.s.status === "running" ? "生成中 · 不可导出" : "未完成 · 不可导出")
      : x.bad ? "与视频当前设置不一致"
      : `${x.pk ? `${x.pk.label}${x.pk.take.post ? ` · ${x.pk.take.post}` : ""} · ` : ""}${x.sec} 秒${x.mod ? " · 已修改" : ""}`;
    return { id, idx: segIndex(x.i), name: x.s.name, done: x.ok, on: x.ok && !!sel[id], bad: x.bad, note, danger: x.bad || x.mod };
  });
  const chosen = rows.filter((r) => r.on).map((r) => r.id);
  const badIds = chosen.filter((id) => info.get(id)!.bad);
  const fps = new Set(chosen.map((id) => info.get(id)!.s.genFps ?? 24)).size > 1;
  const sum = chosen.reduce((a, id) => a + info.get(id)!.sec, 0);
  const totalSec = sum - (o.transition !== "none" && chosen.length > 1 ? TRANSITION_SEC * (chosen.length - 1) : 0);
  const okIds = rows.filter((r) => r.done && !r.bad).map((r) => r.id);
  const blocked = !chosen.length ? "请至少勾选一个已完成片段"
    : badIds.length ? `${badIds.length} 个勾选的片段与视频当前设置不一致`
    : fps ? "所选片段帧率不一致（部分做过插帧），只选同一帧率的片段" : null;
  return {
    rows, order, chosen, badIds, totalSec, blocked,
    modN: chosen.filter((id) => info.get(id)!.mod).length,
    allOn: okIds.length > 0 && okIds.every((id) => sel[id]),
    okIds,
  };
}

export type TakeRowM = {
  id: string; label: string; on: boolean; latest: boolean; bad: boolean; meta: string; sub: string; file: string; thumb: string | null;
  /** 工作流 (2026-10-28): the workflow it was made with, and its ComfyUI graph download when kept. */
  workflow: string | null; graphUrl: string | null;
};
/** 历史版本 (design hs): newest first; 拼接使用, 最新, 与当前设置不一致; an upscale says what it was made from. */
export function takeRows(seg: Segment, video: Video, index: number, takes: Take[], now = Date.now()): TakeRowM[] {
  const h = takeHistory(segTakes(takes, seg.id), seg);
  const label = new Map(h.rows.map((r) => [r.take.id, r.label]));
  const want = segSig(video, seg, index);
  return h.rows.map(({ take: t, label: l, latest, picked }) => ({
    id: t.id, label: l, on: picked, latest, file: t.file, thumb: t.thumb,
    bad: (t.baseDims ?? t.genDims) !== outputLabel(video) || (t.genSig ?? segSig({}, seg, index)) !== want,
    meta: `${takeTime(t.createdAt, now)} · ${t.genDims ?? "—"} · ${t.durationSec} 秒`,
    sub: t.post ? `${t.post}${t.sourceTakeId && label.has(t.sourceTakeId) ? ` · 基于 ${label.get(t.sourceTakeId)}` : ""}` : `${MODE_LABEL[t.mode]} · ${MODEL_LABEL[t.model]} 生成`,
    workflow: t.workflowName, graphUrl: takeWorkflowUrl(t),
  }));
}

export const POST_SCALES = [1.5, 2, 3, 4] as const;
export type PostRow = { id: string; idx: string; name: string; queued: boolean; on: boolean; sub: string; dims: Dims };
/**
 * 后处理 · SeedVR2 (design po): finished segments with a take, each upscaling its picked take (the source is fixed
 * when queued, closure 05). One already queued for an upscale cannot be picked again. A scale is off when the
 * largest take it would apply to ends up above 2K (the server refuses those).
 */
export function postView(o: { video: Video; segs: Segment[]; takes: Take[]; jobs: ActiveJob[]; sel: Record<string, boolean>; scale: number }) {
  const rows: PostRow[] = o.segs.flatMap((s, i) => {
    const pk = finished(s) ? pickedTake(s, o.takes) : null;
    const dims = parseDims(pk?.take.genDims);
    if (!pk || !dims) return [];
    const queued = o.jobs.some((j) => j.kind === "post" && j.targetId === s.id);
    return [{ id: s.id, idx: segIndex(i), name: s.name, queued, on: !queued && !!o.sel[s.id], dims, sub: `${queued ? "超分排队中 · " : ""}${pk.label} · ${dimsLabel(dims)} → ${dimsLabel(scaleDims(dims, o.scale))}` }];
  });
  const chosen = rows.filter((r) => r.on);
  const pool = chosen.length ? chosen : rows;
  const largest = pool.reduce<Dims | null>((a, r) => (!a || r.dims.width * r.dims.height > a.width * a.height ? r.dims : a), null);
  return {
    rows, chosen: chosen.map((r) => r.id),
    allOn: rows.length > 0 && rows.every((r) => r.queued || o.sel[r.id]),
    scales: POST_SCALES.map((k) => ({ k, ok: !largest || postSizeLevel(scaleDims(largest, k)) !== "over" })),
  };
}

/** The upscale to start with: the smaller of ×2 and 1080p for the largest take, as one of the listed scales. */
export function postDefaultScale(rows: Pick<PostRow, "dims">[]): number {
  const largest = rows.reduce<Dims | null>((a, r) => (!a || r.dims.width * r.dims.height > a.width * a.height ? r.dims : a), null);
  const want = largest ? defaultPostScale(largest) : 2;
  return [...POST_SCALES].reverse().find((k) => k <= want) ?? POST_SCALES[0];
}
