import { clock } from "@/lib/dims";
import { MODE_LABEL } from "@/lib/labels";
import { MAX_AUDIO_REFS, voiceSig } from "@/lib/ref-voices";
import { pictureDescs, rewriteChanges } from "@/lib/rewrite-inputs";
import type { ActiveJob, AppState, HistoryJob, Pack, Resource, Segment, Take, User, Video } from "@/lib/types";
import { connects } from "@/lib/video-settings";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";
import { effectivePrompt } from "../videos/pick";
import { segIndex, segmentJobs, segSubjects, segVoices, staleReason, voiceShort } from "../vm";
import { segModified } from "./video-vm";

/**
 * What the phone screens (员工移动端, design EmployeeMobileApp 2026-10-26) derive from AppState. Server rules are the
 * desktop's (vm.ts, pick.ts, lib); this adds the design's wording and grouping.
 */

/** 「雨夜追踪 · 预告片」 → 雨夜追踪. */
export const videoShort = (name: string): string => name.split(" · ")[0];
const baseName = (name: string): string => name.replace(/\.[^.]+$/, "");
export const videoSegs = (segs: Segment[], videoId: string): Segment[] => segs.filter((s) => s.videoId === videoId).sort((a, b) => a.position - b.position);

/** 本月视频额度: what my queued and running generations hold, and what is left. Others' jobs (an admin's 全部) do not count. */
export function videoQuota(me: Pick<User, "id" | "quotaVideoSec">, usedSec: number, jobs: Pick<ActiveJob, "ownerId" | "kind" | "meta">[]) {
  const reserved = jobs.filter((j) => j.ownerId === me.id && (j.kind === "segment" || j.kind === "post")).reduce((a, j) => a + (j.meta.durationSec ?? 0), 0);
  const used = Math.round(usedSec);
  return { quota: me.quotaVideoSec, used, reserved, remaining: Math.max(0, me.quotaVideoSec - used - reserved) };
}
export type Quota = ReturnType<typeof videoQuota>;

export type SegKind = "draft" | "queued" | "running" | "done" | "failed";
/**
 * A video card's segment blocks per state, on the phone and the desktop alike (design 2026-10-31): solid and rounded,
 * none lighter than neutral-300 / accent-300, so they stay visible on a hovered card.
 */
export const STRIP_BG: Record<SegKind, string> = {
  done: "var(--color-accent-600)", running: "var(--color-accent-300)", queued: "var(--color-neutral-400)",
  draft: "var(--color-neutral-300)", failed: "color-mix(in srgb,var(--color-danger,#b4443c) 30%,transparent)",
};
export type SegView = { k: SegKind; label: string; progress: number; queuePos: number | null; modified: boolean; jobId: string | null };
/**
 * A segment's state (design stView): 草稿 / 排队 · 第 n 位 / 生成中 n% / 已完成 (· 已修改) / 失败. 已修改: the take no
 * longer matches the video's size or the Motion / Refine settings (staleReason, export refuses it), or — given the
 * takes (round 3) — the segment's parameters changed since it was generated (paramSig).
 */
export function segView(seg: Segment, video: Video, index: number, jobs: ActiveJob[], gen?: { takes: Take[]; rewriteOn: boolean; rwStale?: boolean }): SegView {
  const [job] = segmentJobs(jobs, seg.id);
  const base = { progress: 0, queuePos: null, modified: false, jobId: job?.id ?? null };
  if (job && job.status !== "running" && job.queuePos !== 0) return { ...base, k: "queued", label: job.queuePos ? `排队 · 第 ${job.queuePos} 位` : "排队中", queuePos: job.queuePos };
  if (job || seg.status === "running") {
    const progress = Math.round(job?.progress ?? 0);
    return { ...base, k: "running", label: `生成中 ${progress}%`, progress, queuePos: 0 };
  }
  if (seg.status === "done") {
    const modified = staleReason(seg, video, index) !== null || (!!gen && segModified(seg, gen.takes, gen.rewriteOn, gen.rwStale));
    return { ...base, k: "done", label: modified ? "已完成 · 已修改" : "已完成", progress: 100, modified };
  }
  if (seg.status === "failed") return { ...base, k: "failed", label: "失败" };
  return { ...base, k: "draft", label: seg.stopped ? "已终止" : "草稿" };
}

/** A video card (design 视频列表): its segments' states in order, totals, linked packs and how many are generating. */
export function videoCard(video: Video, segs: Segment[], jobs: ActiveJob[], packs: Pack[]) {
  const ordered = videoSegs(segs, video.id);
  const views = ordered.map((s, i) => segView(s, video, i, jobs));
  const totalSec = ordered.reduce((a, s) => a + s.durationSec, 0);
  const done = ordered.filter((s) => s.status === "done").length, total = ordered.length;
  const names = video.packIds.map((id) => packs.find((p) => p.id === id)?.name).filter((x): x is string => !!x);
  return {
    strip: views.map((v, i) => ({ k: v.k, progress: v.k === "running" ? v.progress : 0, sec: ordered[i].durationSec })),
    summary: total ? `${total} 个片段 · ${clock(totalSec)} · 完成 ${done}/${total}` : "还没有片段",
    generating: views.filter((v) => v.k === "running" || v.k === "queued").length,
    packs: names.length ? names.join("、") : "未关联资源包",
    done, total, totalSec,
  };
}

/** 改写稿已过期 as the server judges it on 生成 (segmentRewriteChanges): what changed since the rewrite. */
export function segStale(seg: Segment, s: Pick<AppState, "segments" | "subjects" | "resources">): string[] {
  if (!seg.rewrite) return [];
  const index = videoSegs(s.segments, seg.videoId).findIndex((x) => x.id === seg.id);
  return rewriteChanges(seg, segSubjects(seg, s.subjects).map((j) => j.resId), connects(seg, index), voiceSig(segVoices(seg, s.resources)), pictureDescs(seg, (id) => s.resources.find((r) => r.id === id)));
}
const STALE: Record<string, string> = { 模式: "模式已切换", 原文: "原文已修改", 图片描述: "图片描述已修改", 片段素材: "引用素材已变化", 全局主体: "全局主体已变化", 首帧: "首帧已更换", 尾帧: "尾帧已更换", 衔接: "Motion 衔接已变化", 音色: "音色已变化" };
export const staleText = (changes: string[]): string => changes.map((c) => STALE[c] ?? `${c}已变化`).join("、");

const REF = /[@＠]([0-9０-９]+)/g;
/** The first @n in the prompt with no material behind it (closure 01), or null. */
export function danglingRef(prompt: string, count: number): number | null {
  for (const m of prompt.matchAll(REF)) {
    const n = Number(m[1].replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10)));
    if (n < 1 || n > count) return n;
  }
  return null;
}

export type Blocker = { text: string; detail?: string; danger: boolean };
/**
 * Why the segment cannot be generated yet (design invalidOf), or null. The server checks the same on submit, except
 * a dangling @n, which only the phone stops (it would reach H3 as a literal "@3").
 */
export function segBlocker(seg: Segment, o: { resources: Resource[]; subjects: number; opensOnPrev: boolean; rewriteOn: boolean; resIssue: string | null }): Blocker | null {
  if (o.resIssue) return { text: "分辨率不够 · 在「输出设置」里调高", detail: o.resIssue, danger: true };
  const res = (id: string | null) => (id ? o.resources.find((r) => r.id === id) : undefined);
  if (seg.mode === "ref") {
    if (!seg.refs.length && !o.subjects) return { text: "先添加引用素材", danger: false };
    if (seg.refs.some((id) => !res(id))) return { text: "有素材已被删除，先移除", danger: true };
    if (seg.refs.some((id) => res(id)!.status !== "ready")) return { text: "素材还在生成中…", danger: false };
    const sendsRewrite = o.rewriteOn && seg.rewrite?.use === "rw" && !!seg.rewrite.text.trim();
    const bad = sendsRewrite ? null : danglingRef(seg.prompt, o.subjects + seg.refs.length);
    return bad === null ? null : { text: `提示词里的 @${bad} 没有对应素材`, danger: true };
  }
  if (seg.mode === "frames") {
    if (!seg.firstRes && !o.opensOnPrev) return { text: "先选择首帧", danger: false };
    const first = res(seg.firstRes);
    if (seg.firstRes && !first) return { text: "首帧图片已删除，请重选", danger: true };
    if (first && first.status !== "ready") return { text: "首帧还在生成中…", danger: false };
    if (seg.lastRes && !res(seg.lastRes)) return { text: "尾帧图片已删除，重选或移除", danger: true };
    return null;
  }
  return effectivePrompt(seg, o.rewriteOn).trim() ? null : { text: "先写提示词", danger: false };
}

/** The segment page's bottom bar (design ed.note1 / note2), and whether the length passes what is left (申请额度). */
export function genNote(o: { view: SegView; blocker: Blocker | null; dur: number; quota: Quota; requested: boolean; model: string; workflow: string; rw: "none" | "rw" | "stale" }): { note1: string; note2: string; tone: "danger" | "muted" | "normal"; over: boolean } {
  const tail = `${o.model} · ${o.workflow}${o.rw === "rw" ? " · 改写稿" : o.rw === "stale" ? " · 改写稿已过期" : ""}`;
  if (o.view.k === "running" || o.view.k === "queued") {
    const note1 = o.view.k === "queued" ? (o.view.queuePos ? `排队中 · 第 ${o.view.queuePos} 位` : "排队中") : `生成中 ${o.view.progress}%`;
    return { note1, note2: `已预占 ${o.dur} 秒 · ${tail}`, tone: "normal", over: false };
  }
  if (o.blocker) return { note1: o.blocker.text, note2: o.blocker.detail ?? tail, tone: o.blocker.danger ? "danger" : "muted", over: false };
  if (o.dur > o.quota.remaining) {
    return { note1: `额度不足 · 本月剩余 ${o.quota.remaining} 秒`, note2: o.requested ? "已申请，管理员处理后即可生成；也可缩短时长" : "可缩短时长，或向管理员申请额度", tone: "danger", over: true };
  }
  return { note1: `消耗 ${o.dur} 秒 · 剩余 ${o.quota.remaining} 秒`, note2: `${o.view.modified ? "成片基于修改前的参数 · " : ""}${tail}`, tone: "normal", over: false };
}

export type BindRow = { at: string; who: string; to: string; audio: string; ok: boolean };
const LEFT_OUT = { deleted: "音色已删除 · H3 自动配音", audFull: "音频位已满 · H3 自动配音", totFull: "引用已满 · H3 自动配音" } as const;
/** 音色绑定 · 写入提示词 (design ed.vbind): each picture with a 音色 and each 音色 among the references, with its <Audio N>. */
export function voiceBindRows(seg: Segment, resources: Resource[]): { rows: BindRow[]; note: string; show: boolean } {
  const rv = segVoices(seg, resources);
  const rows: BindRow[] = [];
  let images = 0;
  seg.refs.forEach((id, i) => {
    const r = resources.find((x) => x.id === id);
    if (!r) return;
    const at = `@${i + 1}`;
    if (r.type === "voice") rows.push({ at, who: "画外", to: voiceShort(r.name), audio: `Audio ${rv.audios.find((a) => a.refId === id)!.audio}`, ok: true });
    if (r.type !== "image") return;
    images++;
    const s = rv.states[id];
    if (s) rows.push(s.state === "on" ? { at, who: baseName(r.name), to: voiceShort(s.voice!.name), audio: `Audio ${s.audio}`, ok: true } : { at, who: baseName(r.name), to: LEFT_OUT[s.state], audio: "", ok: false });
  });
  const bound = Object.keys(rv.states).length;
  const note = !rows.length ? "本片段没有音色引用，人声由 H3 自动配音。在人物图片下方选择音色。" : bound < images ? "未选音色的人物由 H3 自动配音。" : "改写时会把这些音色描述写进提示词。";
  return { rows, note, show: seg.mode === "ref" && images > 0 };
}

/** Why another material cannot join the 引用 (design toggleRef): 9 references in all, a picture's 音色 included; 3 audio; 3 videos. */
export function addRefBlock(seg: Segment, r: Resource, resources: Resource[], subjects: number): string | null {
  const rv = segVoices(seg, resources);
  if (subjects + rv.total >= MAX_REFS) return `最多 ${MAX_REFS} 个引用素材`;
  if ((r.type === "audio" || r.type === "voice") && rv.audioCount >= MAX_AUDIO_REFS) return `音频位已满（${MAX_AUDIO_REFS} 段），先移除一段音频`;
  if (r.type === "video" && seg.refs.filter((id) => resources.find((x) => x.id === id)?.type === "video").length >= 3) return "最多引用 3 段视频";
  return null;
}
/** Why the picture cannot take a 音色 now (design vs.full); changing one it already has is always allowed. */
export function voiceFull(seg: Segment, picId: string, resources: Resource[], subjects: number): string | null {
  const rv = segVoices(seg, resources);
  if (rv.states[picId]) return null;
  if (rv.audioCount >= MAX_AUDIO_REFS) return `本片段音频位已满（${MAX_AUDIO_REFS} 段）。先移除一段音频素材，再给这个人物选音色。`;
  if (subjects + rv.total >= MAX_REFS) return `本片段引用已满（${MAX_REFS} 个）。先移除一个素材再选音色。`;
  return null;
}

export type ResUse = { title: string; how: string; videoId: string; segId: string };
/** Where a material is used (design usedIn): 引用 @n, 首帧 / 尾帧, or as a picture's 音色. */
export function resourceUses(resId: string, videos: Video[], segments: Segment[], resources: Resource[]): ResUse[] {
  const out: ResUse[] = [];
  for (const v of videos) {
    videoSegs(segments, v.id).forEach((s, i) => {
      const at = { title: `${videoShort(v.name)} · ${segIndex(i)} ${s.name}`, videoId: v.id, segId: s.id };
      if (s.mode === "ref" && s.refs.includes(resId)) return void out.push({ ...at, how: `引用 @${s.refs.indexOf(resId) + 1}` });
      if (s.mode === "frames" && (s.firstRes === resId || s.lastRes === resId)) return void out.push({ ...at, how: s.firstRes === resId ? "首帧" : "尾帧" });
      const pic = s.mode === "ref" ? s.refs.find((id) => s.refVoice[id] === resId) : undefined;
      if (pic) out.push({ ...at, how: `@${s.refs.indexOf(pic) + 1} ${baseName(resources.find((r) => r.id === pic)?.name ?? "")} 的音色` });
    });
  }
  return out;
}

/** 素材面板: the video's linked packs first. */
export const packOrder = (packs: Pack[], linked: string[]): Pack[] => [...packs.filter((p) => linked.includes(p.id)), ...packs.filter((p) => !linked.includes(p.id))];

/** Where a toast or a task leads; `sheet: "hist"` opens the segment's 历史版本 (an upscale, round 3). */
export type Target = { k: "seg"; videoId: string; segId: string; sheet?: "hist" } | { k: "res"; packId: string; resId?: string } | { k: "video"; videoId: string };
export function targetHref(t: Target): string {
  if (t.k === "seg") return `/mobile/v/${t.videoId}/s/${t.segId}${t.sheet ? `?sheet=${t.sheet}` : ""}`;
  if (t.k === "video") return `/mobile/v/${t.videoId}`;
  return `/mobile/packs/${t.packId}${t.resId ? `?res=${t.resId}` : ""}`;
}
function segAt(s: Pick<AppState, "segments" | "videos">, segId: string): { seg: Segment; video: Video; index: number } | null {
  const seg = s.segments.find((x) => x.id === segId);
  const video = seg && s.videos.find((v) => v.id === seg.videoId);
  return seg && video ? { seg, video, index: videoSegs(s.segments, video.id).findIndex((x) => x.id === seg.id) } : null;
}
const KIND = { segment: "片段", image: "AI 生成图片", tts: "语音", post: "后处理", voice_design: "AI 设计音色" } as const;

export type TaskRow = { key: string; jobId: string | null; exportId: string | null; title: string; sub: string; icon: string; head: boolean; progress: number; wait: string | null; to: Target | null };
/** 任务 · 进行中 (design tasks): the queue in ComfyUI's order (as the desktop's queueTasks), then running exports. */
export function taskRows(s: Pick<AppState, "jobs" | "segments" | "videos" | "resources" | "exports">): TaskRow[] {
  const rows: TaskRow[] = [...s.jobs].sort((a, b) => (a.queuePos ?? 1e9) - (b.queuePos ?? 1e9) || a.createdAt - b.createdAt).map((j) => {
    const head = j.status === "running" || j.queuePos === 0;
    const base = { key: j.id, jobId: j.id, exportId: null, head, progress: head ? Math.round(j.progress) : 0, wait: head ? null : j.queuePos ? `排队中 · 第 ${j.queuePos} 位` : "排队中" };
    const at = j.kind === "segment" || j.kind === "post" ? segAt(s, j.targetId) : null;
    if (at && j.kind === "post") {
      // 后处理 (round 3): which one, and its result lands in 历史版本.
      return { ...base, title: `${segIndex(at.index)} ${at.seg.name}`, sub: `${j.meta.post ?? "后处理"} · ${videoShort(at.video.name)}`, icon: "sparkle", to: { k: "seg", videoId: at.video.id, segId: at.seg.id, sheet: "hist" } };
    }
    if (at) {
      const sub = `片段 · ${videoShort(at.video.name)} · ${j.meta.durationSec ?? at.seg.durationSec} 秒 · ${MODE_LABEL[j.meta.mode ?? at.seg.mode]}`;
      return { ...base, title: `${segIndex(at.index)} ${at.seg.name}`, sub, icon: "film", to: { k: "seg", videoId: at.video.id, segId: at.seg.id } };
    }
    const r = j.kind === "image" ? s.resources.find((x) => x.id === j.targetId) : undefined;
    if (r) return { ...base, title: r.name, sub: `${r.name.startsWith("FaceSwap_") ? "FaceSwap" : "AI 生成图片"} · ${j.whereLabel}`, icon: "image", to: { k: "res", packId: r.packId } };
    return { ...base, title: j.label, sub: `${KIND[j.kind]} · ${j.whereLabel}`, icon: j.kind === "image" ? "image" : j.kind === "segment" || j.kind === "post" ? "film" : "mic", to: null };
  });
  for (const e of s.exports.filter((x) => x.status === "running")) {
    const v = s.videos.find((x) => x.id === e.videoId);
    rows.push({ key: e.id, jobId: null, exportId: e.id, title: `${v?.name ?? "视频"}.mp4`, sub: "导出拼接", icon: "download", head: true, progress: Math.round(e.progress), wait: null, to: v ? { k: "video", videoId: v.id } : null });
  }
  return rows;
}

const DAY = 86_400_000;
/** When something ended, as the design lists it: 09:12 today, 昨天, else 10月24日. */
export function timeLabel(at: number, now = Date.now()): string {
  const d = new Date(at), t = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(t) - day(d)) / DAY);
  if (diff === 0) return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return diff === 1 ? "昨天" : `${d.getMonth() + 1}月${d.getDate()}日`;
}

export type HistAction = { k: "retry"; segId: string; to: Target } | { k: "open"; to: Target } | { k: "download"; file: string; name: string };
export type HistRow = { key: string; title: string; sub: string; failed: boolean; at: number; time: string; act: HistAction | null; actLabel: string };
/** 任务 · 最近 (design hist): ended jobs and exports of the last 3 days, latest first, each with what its button does. */
export function historyRows(s: Pick<AppState, "history" | "exports" | "segments" | "videos" | "resources" | "packs" | "jobs">, now = Date.now()): HistRow[] {
  const rows: HistRow[] = s.history.map((h): HistRow => {
    const at = h.finishedAt ?? 0;
    const failed = h.status === "error";
    const base = { key: h.id, at, time: timeLabel(at, now), failed };
    const why = failed ? `生成失败 · ${h.error ?? "未知错误"}` : h.status === "cancelled" ? "已终止" : null;
    const p = h.kind === "segment" || h.kind === "post" ? segAt(s, h.targetId) : null;
    if (p) {
      const to: Target = { k: "seg", videoId: p.video.id, segId: p.seg.id };
      // Only while that failure still stands: not once the segment was regenerated, nor while it generates again.
      const retry = failed && h.kind === "segment" && p.seg.status === "failed" && !segmentJobs(s.jobs, p.seg.id).length;
      return { ...base, title: `${segIndex(p.index)} ${p.seg.name}`, sub: why ?? `${h.kind === "post" ? "后处理" : "片段"} · ${p.video.name}`, act: retry ? { k: "retry", segId: p.seg.id, to } : { k: "open", to }, actLabel: retry ? "重试" : "查看" };
    }
    const r = h.kind === "image" && h.status === "success" ? s.resources.find((x) => x.id === h.targetId) : undefined;
    const pack = r && s.packs.find((x) => x.id === r.packId);
    if (r && pack) return { ...base, title: r.name, sub: `AI 生成图片 · ${pack.name}`, act: { k: "open", to: { k: "res", packId: pack.id, resId: r.id } }, actLabel: "查看" };
    return { ...base, title: h.label, sub: why ?? `${KIND[h.kind]} · ${h.whereLabel}`, act: null, actLabel: "" };
  });
  for (const e of s.exports) {
    if (e.status === "running" || e.createdAt < now - 3 * DAY) continue;
    const v = s.videos.find((x) => x.id === e.videoId);
    const name = `${v?.name ?? "视频"}.mp4`;
    const ok = e.status === "done" && !!e.file;
    const cancelled = e.error === CANCELLED;
    rows.push({ key: e.id, title: name, sub: e.status === "done" ? "导出完成" : cancelled ? "已取消导出" : `导出失败 · ${e.error ?? "未知错误"}`, failed: e.status === "failed" && !cancelled, at: e.createdAt, time: timeLabel(e.createdAt, now), act: ok ? { k: "download", file: e.file!, name } : null, actLabel: ok ? "下载" : "" });
  }
  return rows.sort((a, b) => b.at - a.at);
}

export type Notice = { text: string; to: Target | null };
/**
 * 任务与通知 (closure 09): my jobs that ended since the last poll, as toasts. `seen` holds the history ids already
 * handled; others' jobs (an admin viewing 全部) and stopped ones say nothing.
 */
export function newNotices(seen: ReadonlySet<string>, s: Pick<AppState, "history" | "segments" | "videos" | "resources" | "packs">, meId: string): Notice[] {
  const out: Notice[] = [];
  for (const h of s.history) {
    if (seen.has(h.id) || h.ownerId !== meId || h.status === "cancelled") continue;
    const ok = h.status === "success";
    if (h.kind === "post") {
      // Round 3: an upscale becomes the take used for export (unless another was picked meantime); 查看 opens 历史版本.
      const p = segAt(s, h.targetId);
      out.push({ text: `${p ? `${segIndex(p.index)} ${p.seg.name}` : h.label} 后处理${ok ? "完成 · 新版本已用于拼接" : "失败"}`, to: p ? { k: "seg", videoId: p.video.id, segId: p.seg.id, sheet: "hist" } : null });
    } else if (h.kind === "segment") {
      const p = segAt(s, h.targetId);
      out.push({ text: `${p ? `${segIndex(p.index)} ${p.seg.name}` : h.label} 生成${ok ? "完成" : "失败"}`, to: p ? { k: "seg", videoId: p.video.id, segId: p.seg.id } : null });
    } else if (h.kind === "image") {
      const r = s.resources.find((x) => x.id === h.targetId);
      const pack = r && s.packs.find((x) => x.id === r.packId);
      out.push(ok && r && pack ? { text: `「${r.name}」已存入${pack.name}`, to: { k: "res", packId: pack.id, resId: r.id } } : { text: `${h.label} 生成失败`, to: null });
    }
  }
  return out;
}

/** What a cancelled export's error reads (lib/export cancelExport). */
const CANCELLED = "已取消";
/** 导出完成 / 失败 toasts: my exports that ended since the last poll (`prev`: id → status then; null on the first poll). */
export type ExportNotice = { text: string; download: { file: string; name: string } | null };
export function exportNotices(prev: ReadonlyMap<string, string> | null, s: Pick<AppState, "exports" | "videos">, meId: string): ExportNotice[] {
  if (!prev) return [];
  return s.exports.flatMap((e): ExportNotice[] => {
    const v = s.videos.find((x) => x.id === e.videoId);
    // 取消导出 already said 已取消导出 (round 3).
    if (prev.get(e.id) !== "running" || e.status === "running" || e.error === CANCELLED || v?.ownerId !== meId) return [];
    const name = v.name;
    return e.status === "done" && e.file ? [{ text: `「${name}」导出完成`, download: { file: e.file, name: `${name}.mp4` } }] : [{ text: `「${name}」导出失败`, download: null }];
  });
}

/** The 任务 tab's badge: my jobs and my running exports (an admin's 全部 shows others' in the list, not the count). */
export function myBadge(s: Pick<AppState, "jobs" | "exports" | "videos">, meId: string): number {
  const mine = new Set(s.videos.filter((v) => v.ownerId === meId).map((v) => v.id));
  return s.jobs.filter((j) => j.ownerId === meId).length + s.exports.filter((e) => e.status === "running" && mine.has(e.videoId)).length;
}

/** The tab a page belongs to: 视频 0, 资源包 1, 任务 2, 我的 3. */
export const tabOf = (path: string): number => (path.startsWith("/mobile/packs") ? 1 : path.startsWith("/mobile/tasks") ? 2 : path.startsWith("/mobile/me") ? 3 : 0);
/** Each tab remembers the page it was left on (design: switching back returns there). */
export function tabMemory(mem: readonly (string | undefined)[], path: string): (string | undefined)[] {
  const next = [...mem];
  next[tabOf(path)] = path;
  return next;
}

/**
 * The 改写模型 AI 改写 uses (round 3): the one picked in 改写选项 while the app is open, else the config's default — if
 * it has an API key; else the first model that has one (null: none can be used).
 */
export function rwModelName(picked: string | null, c: { rwModel: string; models: { name: string; key: string }[] }): string | null {
  const keyed = c.models.filter((x) => x.key).map((x) => x.name);
  const want = picked ?? c.rwModel;
  return keyed.includes(want) ? want : keyed[0] ?? null;
}

/** How one segment of 按当前设置重新生成 went: queued, needs fixing first, waits for the previous one (Motion), or refused. */
export type RegenOutcome = "ok" | "blocked" | "motion" | { error: string };
/** The toast after 按当前设置重新生成 (closure 02): what was queued and why the rest was not. */
export function regenSummary(outcomes: RegenOutcome[]): string {
  const n = (k: RegenOutcome) => outcomes.filter((o) => o === k).length;
  const errors = outcomes.filter((o): o is { error: string } => typeof o === "object");
  const ok = n("ok"), blocked = n("blocked"), motion = n("motion");
  if (!ok && !motion && !errors.length) return "这些片段需要先修正才能生成";
  if (!ok && !motion && !blocked) return `未能提交：${errors[0].error}`;
  const rest = [
    motion && `${motion} 个要等前一片段生成完（Motion 衔接）`, blocked && `${blocked} 个需先修正`,
    errors.length && `${errors.length} 个未能提交：${errors[0].error}`,
  ].filter((x): x is string => !!x);
  return [...(ok ? [`已按当前设置重新排队 ${ok} 个片段`] : []), ...rest].join(" · ");
}

/** A /mobile page: which screen, and its ids (the phone app switches screens itself, 2026-10-27). */
export type Route =
  | { k: "videos" } | { k: "video"; id: string } | { k: "seg"; id: string; seg: string }
  | { k: "packs" } | { k: "pack"; id: string } | { k: "tasks" } | { k: "me" } | { k: "missing" };
export function parseRoute(pathname: string): Route {
  const p = pathname.replace(/^\/mobile\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (!p.length) return { k: "videos" };
  if (p[0] === "v" && p.length === 2) return { k: "video", id: p[1] };
  if (p[0] === "v" && p.length === 4 && p[2] === "s") return { k: "seg", id: p[1], seg: p[3] };
  if (p[0] === "packs" && p.length === 1) return { k: "packs" };
  if (p[0] === "packs" && p.length === 2) return { k: "pack", id: p[1] };
  if (p.length === 1 && (p[0] === "tasks" || p[0] === "me")) return { k: p[0] };
  return { k: "missing" };
}
