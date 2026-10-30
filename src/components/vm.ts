import { clock, dimsLabel } from "@/lib/dims";
import { finalDims, segSig } from "@/lib/video-settings";
import { MODE_LABEL, MODEL_LABEL, SOURCE_LABEL, TYPE_LABEL } from "@/lib/labels";
import { recipeFor, SUGGESTED_RES_768, videoCap, type Workflows } from "@/lib/recipes";
import type { ImageSizeSpec } from "@/lib/image-size";
import { refVoices, type RefVoices } from "@/lib/ref-voices";
import type { CSSProperties } from "react";
import type { ActiveJob, Resource, Segment, Subject, Take, Video } from "@/lib/types";

/** What an editable field shows: the user's draft while focused, the in-flight value until the server catches up. */
export function syncDraft(s: { focused: boolean; draft: string; incoming: string; pending: string | null }): string {
  if (s.focused) return s.draft;
  if (s.pending !== null) return s.pending;
  return s.incoming;
}

export type SegTone = "done" | "running" | "draft" | "failed";
export function segStatus(seg: Pick<Segment, "status" | "stopped">): { label: string; tagClass: string; tone: SegTone } {
  if (seg.status === "done") return { label: "已完成", tagClass: "tag tag-accent", tone: "done" };
  if (seg.status === "running") return { label: "生成中", tagClass: "tag tag-outline", tone: "running" };
  if (seg.status === "failed") return { label: "失败", tagClass: "tag tag-neutral", tone: "failed" };
  return { label: seg.stopped ? "已终止" : "草稿", tagClass: "tag tag-neutral", tone: "draft" };
}
/** Thumbnail colours per tone (design segDec). */
export const TONE_VISUAL: Record<SegTone, { bg: string; fg: string; bs: string }> = {
  done: { bg: "var(--color-accent-800)", fg: "var(--color-accent-200)", bs: "solid" },
  running: { bg: "var(--color-accent-100)", fg: "var(--color-accent-700)", bs: "solid" },
  draft: { bg: "transparent", fg: "var(--color-neutral-600)", bs: "dashed" },
  failed: { bg: "var(--color-neutral-200)", fg: "var(--color-neutral-700)", bs: "solid" },
};
/**
 * A slot of the video card's segment strip, rounded like the card around it (design 2026-10-31). One not generated yet is a
 * dashed frame filled with dashed diagonals: a hatch layer of its own, so the mask cutting the diagonals into dashes
 * leaves the frame whole, clipped to the rounded corners.
 */
const STRIP_RADIUS = 6;
export function stripSlot(tone: SegTone): { box: CSSProperties; hatch?: CSSProperties } {
  const t = TONE_VISUAL[tone];
  if (tone !== "draft") return { box: { background: t.bg, border: `1px ${t.bs} var(--color-divider)`, borderRadius: STRIP_RADIUS } };
  return {
    box: { position: "relative", border: "1px dashed var(--color-neutral-400)", borderRadius: STRIP_RADIUS, overflow: "hidden" },
    hatch: {
      position: "absolute", inset: 0,
      backgroundImage: "repeating-linear-gradient(-45deg, var(--color-neutral-400) 0 1px, transparent 1px 7px)",
      maskImage: "repeating-linear-gradient(45deg, #000 0 4px, transparent 4px 7px)",
    },
  };
}
export const segIndex = (i: number): string => String(i + 1).padStart(2, "0");
export const videoSummary = (segs: Segment[]): string =>
  `${segs.length} 个片段 · 已完成 ${segs.filter((s) => s.status === "done").length} · ${clock(segs.reduce((a, s) => a + s.durationSec, 0))}`;
export const packCounts = (res: Resource[]): string =>
  (["image", "video", "audio", "voice"] as const).map((t) => `${TYPE_LABEL[t]} ${res.filter((r) => r.type === t).length}`).join(" · ");
/** What a take is delivered at: the output size, or output × scale with Refine on. */
export const outputLabel = (video: Video): string => dimsLabel(finalDims(video.ratio, video.res, video.refine));
/**
 * Why a finished take no longer matches the video: other final size, or other Motion / Refine settings.
 * `index` is the segment's place in the video (the first one never connects to a previous one).
 */
export function staleReason(seg: Segment, video: Video, index: number): "dims" | "sig" | null {
  if (seg.status !== "done") return null;
  // 后处理 takes are compared by the size they were generated at; their upscaled size is extra.
  const dims = seg.genBaseDims ?? seg.genDims;
  if (dims && dims !== outputLabel(video)) return "dims";
  return (seg.genSig ?? segSig({}, seg, index)) !== segSig(video, seg, index) ? "sig" : null;
}
export const isStale = (seg: Segment, video: Video, index: number): boolean => staleReason(seg, video, index) !== null;
/**
 * 768p workflows (design 2026-10-26): the smallest pixel budget a video's segments allow (0: any), and the line that
 * says which segments on which workflows ask for it.
 */
export function resFloor(segs: Segment[], c: { workflows: Workflows }): { mp: number; line: string } {
  const at = segs.map((s) => ({ s, r: recipeFor(c, videoCap(s.mode, s.model)) })).filter(({ r }) => r.minMp);
  if (!at.length) return { mp: 0, line: "" };
  const mp = Math.max(...at.map(({ r }) => r.minMp!));
  const shorts = [...new Set(at.map(({ r }) => r.short))];
  return { mp, line: `${at.map(({ s }) => `「${s.name}」`).join("")}用的${shorts.map((x) => `「${x}」`).join("")}是 768p 模型，分辨率需不低于 ${mp}MP（建议 ${SUGGESTED_RES_768}）` };
}
/** Place of a segment in its video's order. */
export const segPosIndex = (segs: Segment[], seg: Segment): number =>
  [...segs].filter((s) => s.videoId === seg.videoId).sort((a, b) => a.position - b.position).findIndex((s) => s.id === seg.id);

/** The frame rate a segment exports at: its picked take's (48 after 插帧, else H3's 24). */
export const segFps = (s: Pick<Segment, "genFps">): number => s.genFps ?? 24;
export function exportCheck(segs: Segment[], video: Video, selected: string[]) {
  const chosen = selected.map((id) => segs.find((s) => s.id === id)).filter((s): s is Segment => !!s && s.status === "done");
  const mismatch = chosen.some((s) => isStale(s, video, segPosIndex(segs, s)));
  // Takes at different frame rates are not stitched: give the rest 插帧 too, or pick takes of one rate.
  const fpsMismatch = new Set(chosen.map(segFps)).size > 1;
  return { chosen, mismatch, fpsMismatch, blocked: !chosen.length || mismatch || fpsMismatch, totalSec: chosen.reduce((a, s) => a + s.durationSec, 0) };
}

export type QueueTask = { jobId: string; name: string; kind: string; where: string; wf: string; pid: string; stateLabel: string; stateClass: string; progress: number; isHead: boolean };
const KIND = { segment: "片段", image: "图片", tts: "音频", post: "后处理", voice_design: "音色" } as const;
export function queueTasks(jobs: ActiveJob[]): QueueTask[] {
  return [...jobs]
    .sort((a, b) => (a.queuePos ?? 1e9) - (b.queuePos ?? 1e9) || a.createdAt - b.createdAt)
    .map((j) => {
      const head = j.status === "running" || j.queuePos === 0;
      return {
        jobId: j.id, name: j.label, kind: KIND[j.kind], where: j.whereLabel, wf: j.workflowName, pid: `#${j.promptId.slice(0, 6)}`,
        stateLabel: head ? "执行中" : j.queuePos ? `排队中 · 第 ${j.queuePos} 位` : "排队中",
        stateClass: head ? "tag tag-accent" : "tag tag-neutral", progress: Math.round(j.progress), isHead: head,
      };
    });
}

/** A segment's own queued / running generations (each 生成 queues one): the one executing first, then in queue order. */
export function segmentJobs(jobs: ActiveJob[], segId: string): ActiveJob[] {
  const head = (j: ActiveJob) => (j.status === "running" || j.queuePos === 0 ? 0 : 1);
  return jobs
    .filter((j) => j.kind === "segment" && j.targetId === segId)
    .sort((a, b) => head(a) - head(b) || (a.queuePos ?? 1e9) - (b.queuePos ?? 1e9) || a.createdAt - b.createdAt);
}

export function segRefs(s: Segment): string[] {
  return s.mode === "frames" ? [s.firstRes, s.lastRes].filter((x): x is string => !!x) : s.mode === "ref" ? s.refs : [];
}
/** Segments that use a resource, including 引用 segments ticking a 全局主体 made from it. */
export function resourceUsage(resId: string, videos: Video[], segs: Segment[], subjects: Subject[] = []): string[] {
  const out: string[] = [];
  for (const v of videos) {
    const vs = segs.filter((s) => s.videoId === v.id).sort((a, b) => a.position - b.position);
    vs.forEach((s, i) => {
      if (segRefs(s).includes(resId) || segSubjects(s, subjects).some((j) => j.resId === resId)) out.push(`${v.name.split(" · ")[0]} · ${segIndex(i)}`);
    });
  }
  return out;
}

export const nameWidth = (name: string): number =>
  Math.min(30, Math.max(6, [...name].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0) + 2));

export type LayoutKey = "A" | "B" | "C";
const LAYOUTS = {
  A: { label: "A", title: "三栏 · 底部时间线", areas: "'res edit' 'tl tl'", cols: "288px minmax(0,1fr)", rows: "minmax(0,1fr) auto", tlDir: "row", tlWrap: "nowrap", tlOX: "auto", tlOY: "hidden", tlMaxH: "none", tlBw: "1px 0 0 0", resBw: "0 1px 0 0", cardW: "168px", cardDir: "column", thumbW: "100%" },
  B: { label: "B", title: "左侧分镜列表 · 右侧资源", areas: "'tl edit res'", cols: "244px minmax(0,1fr) 288px", rows: "minmax(0,1fr)", tlDir: "column", tlWrap: "nowrap", tlOX: "hidden", tlOY: "auto", tlMaxH: "none", tlBw: "0 1px 0 0", resBw: "0 0 0 1px", cardW: "100%", cardDir: "row", thumbW: "80px" },
  C: { label: "C", title: "顶部分镜板 · 右侧资源", areas: "'tl tl' 'edit res'", cols: "minmax(0,1fr) 300px", rows: "auto minmax(0,1fr)", tlDir: "row", tlWrap: "wrap", tlOX: "hidden", tlOY: "auto", tlMaxH: "236px", tlBw: "0 0 1px 0", resBw: "0 0 0 1px", cardW: "184px", cardDir: "column", thumbW: "100%" },
} as const;
export const LAYOUT_KEYS: LayoutKey[] = ["A", "B", "C"];
/** Editor layout until the browser remembers another choice: B · 左侧分镜列表 · 右侧资源. */
export const DEFAULT_LAYOUT: LayoutKey = "B";
export function editorLayout(key: LayoutKey, resCollapsed: boolean, tlCollapsed: boolean) {
  const L0 = LAYOUTS[key];
  const cols = {
    A: resCollapsed ? "40px minmax(0,1fr)" : L0.cols,
    B: `${tlCollapsed ? "40px" : "244px"} minmax(0,1fr) ${resCollapsed ? "40px" : "288px"}`,
    C: resCollapsed ? "minmax(0,1fr) 40px" : L0.cols,
  }[key];
  return { ...L0, cols: resCollapsed || (tlCollapsed && key === "B") ? cols : (L0.cols as string), tlRail: tlCollapsed && key === "B", resLeft: key === "A" };
}
export const layoutMeta = (key: LayoutKey) => ({ label: LAYOUTS[key].label, title: LAYOUTS[key].title });

export function pseudoBars(seed: string, n: number): number[] {
  const s = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
  return Array.from({ length: n }, (_, i) => Math.round((0.2 + 0.72 * Math.abs(Math.sin(s * 1.7 + i * 0.83) * Math.cos(i * 0.37 + s))) * 100) / 100);
}

/** `n` bars from a waveform of any length: the loudest of each stretch (stretches repeat when there are fewer). */
export function resampleBars(peaks: number[], n: number): number[] {
  if (!peaks.length) return Array(n).fill(0);
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i * peaks.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * peaks.length) / n));
    return Math.max(...peaks.slice(a, b));
  });
}

/**
 * Preview metadata; `scroll` marks free text, shown in a fixed-height scrolling box so it cannot stretch the dialog,
 * and `copy` adds a copy button (the prompt).
 */
export type PreviewFact = { k: string; v: string; scroll?: true; copy?: true };
export function previewFacts(r: Resource, packName: string): PreviewFact[] {
  const facts: PreviewFact[] = [{ k: "来源", v: SOURCE_LABEL[r.source] }];
  if (r.meta.workflow) facts.push({ k: "ComfyUI 工作流", v: r.meta.workflow });
  if (r.meta.prompt) facts.push({ k: "提示词", v: r.meta.prompt, scroll: true, copy: true });
  if (r.meta.voiceNames) facts.push({ k: "音色", v: r.meta.voiceNames });
  // A 音色's transcript is optional (design 2026-10-25): 音色引用 does not need it.
  if (r.type === "voice") facts.push(r.meta.text ? { k: "逐字文本 · 可选", v: r.meta.text, scroll: true } : { k: "逐字文本 · 可选", v: "未填写" });
  else if (r.meta.text) facts.push({ k: "合成文本", v: r.meta.text, scroll: true });
  if (r.type === "voice" && r.meta.lang) facts.push({ k: "语言", v: r.meta.lang });
  if (r.meta.size || (r.width && r.height)) facts.push({ k: "尺寸", v: r.meta.size ?? `${r.width}×${r.height}` });
  else if (r.durationSec) facts.push({ k: "时长", v: clock(r.durationSec) });
  if (r.meta.seed) facts.push({ k: "种子", v: String(r.meta.seed) });
  if (r.meta.error) facts.push({ k: "错误", v: r.meta.error, scroll: true });
  facts.push({ k: "所属资源包", v: packName });
  return facts;
}

export function sizeLabel(spec: ImageSizeSpec, srcLabel = "跟随原图"): string {
  if (spec.sm === "wh") return "自定义";
  if (spec.ratio === "src") return srcLabel;
  return `${spec.ratio} · ${spec.sm === "cmp" ? spec.cmp : spec.mp}MP`;
}

/** Proportions of the little size icon: the custom w × h, the source image (square until there is one), or the ratio. */
export function sizeAspect(spec: ImageSizeSpec, src?: { width: number; height: number }): [number, number] {
  if (spec.sm === "wh") return [spec.cw || 1, spec.ch || 1];
  if (spec.ratio === "src") return src ? [src.width, src.height] : [1, 1];
  const [a, b] = spec.ratio.split(":").map(Number);
  return [a || 1, b || 1];
}

export function downsample(peaks: number[], n: number): number[] {
  if (!peaks.length) return Array(n).fill(0);
  const per = peaks.length / n;
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor(i * per);
    return Math.max(...peaks.slice(a, Math.max(a + 1, Math.floor((i + 1) * per))));
  });
}

export function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const j = index + delta;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[index], out[j]] = [out[j], out[index]];
  return out;
}


export type FsSlot = "face" | "body";
export type FsPicks = { face: string | null; body: string | null; slot: FsSlot };
/** FaceSwap pool click: fills the focused slot (taking the image out of the other slot), then focuses the other slot while it is empty. */
export function fsPick(s: FsPicks, id: string): FsPicks {
  const other: FsSlot = s.slot === "face" ? "body" : "face";
  if (s[other] === id) return { ...s, [s.slot]: id, [other]: null };
  return { ...s, [s.slot]: id, slot: s[other] ? s.slot : other };
}

/**
 * LIVE view of a generating resource (design v10 pvWait / pvLive / pvStep / pvBlur / pvOp): wait for ComfyUI until
 * sampling starts (progress 5 is the tracker's sampler start) or a preview frame arrives; the step is the real one.
 */
export function resourceLive(progress: number, preview?: { step: number; total: number } | null) {
  return {
    wait: !preview && progress <= 5,
    step: preview?.total ? `Step ${preview.step}/${preview.total}` : "生成中",
    blur: `blur(${Math.max(0, Math.round((100 - progress) / 6))}px)`,
    opacity: (0.35 + (0.65 * progress) / 100).toFixed(2),
  };
}

/** Text and placeholder styling of the LIVE view: real sampler step from the preview, frame / time follow progress. */
export function liveLabels(progress: number, durationSec: number, preview?: { step: number; total: number } | null) {
  const frames = durationSec * 24;
  return {
    step: preview?.total ? `Step ${preview.step}/${preview.total}` : "等待预览",
    frame: `帧 ${Math.floor((progress / 100) * frames)}/${frames}`,
    time: `${clock(Math.floor((progress / 100) * durationSec))} / ${clock(durationSec)}`,
    blur: `blur(${Math.max(0, Math.round((100 - progress) / 7))}px)`,
    opacity: (0.3 + (0.7 * progress) / 100).toFixed(2),
  };
}

/**
 * Where the live preview resumes when the next step's clip replaces it: the old playhead carried on by the
 * time since it was read, looped like the player, so a long take is seen through rather than its first seconds.
 */
export function previewResumeAt(saved: { t: number; at: number } | null, now: number, duration: number): number {
  if (!saved || !(duration > 0)) return 0;
  return (saved.t + (now - saved.at) / 1000) % duration;
}

/** 导出 · 背景音乐 (2026-10-27): the ready 音频 of the video's own packs, by name. */
export function exportMusicOptions(resources: Resource[], video: { packIds: string[] }): Resource[] {
  return resources.filter((r) => r.type === "audio" && r.status === "ready" && video.packIds.includes(r.packId)).sort((a, b) => a.name.localeCompare(b.name, "zh"));
}
/** The music's gain under the cut; it is also ducked while the takes' own sound plays. */
export const MUSIC_LEVELS = [{ v: 0.2, l: "轻" }, { v: 0.35, l: "适中" }, { v: 0.6, l: "明显" }] as const;
export const MUSIC_DEFAULT = 0.35;

/**
 * Live preview clips, one download at a time: each sampler step sends the whole take again (a few hundred KB), and on a
 * slow link fetching every step piles the downloads up. While one is in flight a newer step only replaces the waiting
 * one, fetched when it is done; `stop` drops whatever is still to come.
 */
export function latestOnly<T>(get: (src: string) => Promise<T>, done: (v: T) => void): { want: (src: string) => void; stop: () => void } {
  let busy = false, next: string | null = null, stopped = false;
  const run = (src: string) => {
    busy = true;
    void get(src).then((v) => { if (!stopped) done(v); }, () => undefined).finally(() => {
      busy = false;
      const n = next;
      next = null;
      if (n !== null && !stopped) run(n);
    });
  };
  return { want: (src) => { if (stopped) return; if (busy) next = src; else run(src); }, stop: () => { stopped = true; next = null; } };
}

/** `post`: 后处理 tag with the version it was made from, e.g. "SeedVR2 ×2 · 源 v1" (design v24). */
export type TakeRow = { take: Take; label: string; latest: boolean; picked: boolean; post: string | null };
/**
 * 历史片段 (design v11): takes numbered v1…vn oldest first, listed newest first. The one used for export is the
 * segment's picked take, else the latest.
 */
export function takeHistory(takes: Take[], seg: Segment): { count: number; pickLabel: string; rows: TakeRow[] } {
  const ordered = [...takes].sort((a, b) => a.createdAt - b.createdAt);
  const n = ordered.length;
  const pickId = ordered.some((t) => t.id === seg.takeId) ? seg.takeId : ordered[n - 1]?.id;
  const label = new Map(ordered.map((t, i) => [t.id, `v${i + 1}`]));
  const postTag = (t: Take) => (t.post ? (t.sourceTakeId && label.has(t.sourceTakeId) ? `${t.post} · 源 ${label.get(t.sourceTakeId)}` : t.post) : null);
  const rows = ordered.map((take, i) => ({ take, label: `v${i + 1}`, latest: i === n - 1, picked: take.id === pickId, post: postTag(take) }));
  return { count: n, pickLabel: rows.find((r) => r.picked)?.label ?? "", rows: rows.reverse() };
}

/** When a take was made, as the design shows it: 今天 / 昨天 HH:MM, else the date (with the year when not this year). */
export function takeTime(at: number, now = Date.now()): string {
  const d = new Date(at), today = new Date(now);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(today) - day(d)) / 86_400_000);
  if (diff === 0) return `今天 ${hm}`;
  if (diff === 1) return `昨天 ${hm}`;
  const md = `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  return d.getFullYear() === today.getFullYear() ? md : `${d.getFullYear()}年${md}`;
}

/** 实际发送: the prompt ComfyUI got, when it is not the prompt as written (引用 @n → <Picture n>…, the reference preamble). */
export const takeSentPrompt = (t: Take): string | null => (t.sentPrompt && t.sentPrompt !== t.prompt ? t.sentPrompt : null);

export const takeMeta = (t: Take): string => [MODE_LABEL[t.mode], MODEL_LABEL[t.model], t.genDims, `${t.durationSec}s`].filter(Boolean).join(" · ");

/** Every 引用 segment uses all of its video's 全局主体, in list order (design v27); other modes use none. */
export function segSubjects(seg: Segment, subjects: Subject[]): Subject[] {
  if (seg.mode !== "ref") return [];
  return subjects.filter((j) => j.videoId === seg.videoId).sort((a, b) => a.position - b.position);
}

/** 输入顺序 · 点击插入 (design v28): subjects take Picture 1…k, then the segment's own references; each inserts its @N. */
export function picOrder(seg: Segment, subjects: Subject[]): { pic: string; label: string; subject: boolean }[] {
  const list = [
    ...segSubjects(seg, subjects).map(() => ({ subject: true })),
    ...(seg.mode === "ref" ? seg.refs : []).map(() => ({ subject: false })),
  ];
  return list.map((x, i) => ({ pic: `P${i + 1}`, label: `@${i + 1}`, ...x }));
}

/** The `index`-th subject is @index+1 in every 引用 segment of the video (design v27). */
export function subjectUsage(index: number, segs: Segment[]): string {
  return `@${index + 1} · 全部 ${segs.filter((s) => s.mode === "ref").length} 个引用片段`;
}

/** A subject's description is this video's copy of its image's (design v16): has it been changed here? */
export function subjectDescState(subject: { description: string }, res: { description: string } | undefined): { custom: boolean; label: string } {
  const custom = subject.description !== (res?.description ?? "");
  return { custom, label: custom ? "本视频独立描述 · 与资源包不同" : "与资源包描述一致" };
}

/** 批量删除 confirm (design v20): how many segments use any of the chosen resources (directly or via a 引用 segment's subjects). */
export function batchDeleteNote(ids: string[], segs: Segment[], subjects: Subject[]): string {
  const chosen = new Set(ids);
  const n = segs.filter((s) => segRefs(s).some((id) => chosen.has(id)) || segSubjects(s, subjects).some((j) => chosen.has(j.resId))).length;
  return n ? `其中有资源被 ${n} 个片段引用，删除后这些片段会移除对应引用。` : "这些资源未被任何片段引用。";
}

/** A 音色's short name: 「阿离 · 清冷女声」 → 清冷女声. */
export const voiceShort = (name: string): string => name.split(" · ")[1] ?? name;
const baseName = (name: string) => name.replace(/\.[^.]+$/, "");

/** What a 音色描述 can say about a voice, and the words that show it says it. */
const VOICE_ASPECTS: [string, RegExp][] = [
  ["性别", /男|女|姐|妹|哥|弟|爷|奶|婆|叔|姨|童声/],
  ["年龄", /岁|出头|少年|少女|青年|中年|老年|老人|孩|儿童|童声|年轻|成熟|爷|奶|[二三四五六七八九]十/],
  ["音高", /音高|音调|音区|高音|低音|中音|偏高|偏低|尖|细|低沉|高亢|浑厚|粗/],
  ["质感", /明亮|清亮|清脆|沙哑|嘶哑|低哑|气声|温暖|清冷|磁性|鼻音|醇厚|柔和|甜|干净|空灵|厚实|单薄|烟嗓|圆润|软糯|慵懒/],
];
/**
 * A 音色描述 too thin for H3 to hold on to the voice (2026-10-25: with 「高冷学姐」 it sang in another young woman's
 * voice): no gender, or neither pitch nor texture. An empty one has its own warning.
 */
export function voiceDescThin(desc: string): string | null {
  if (!desc.trim()) return null;
  const gaps = VOICE_ASPECTS.filter(([, re]) => !re.test(desc)).map(([k]) => k);
  return gaps.includes("性别") || (gaps.includes("音高") && gaps.includes("质感")) ? `音色描述太简略（缺${gaps.join("、")}），H3 可能换成别的声音` : null;
}

/**
 * A 「～」 inside a quoted line (2026-10-25 A/B: with a 音色 on Turbo, 「来呀～快活呀～」 came out as 来压 / 来一样 and
 * further from the voice than 「来呀。。。快活呀。。。」).
 */
export const tildeInLine = (prompt: string): boolean => /“[^”]*[～〜~][^”]*”|「[^」]*[～〜~][^」]*」|"[^"]*[～〜~][^"]*"|<d>(?:(?!<\/d>).)*[～〜~]/s.test(prompt);

/**
 * 背景音乐 asked for in a prompt (2026-10-27 A/B on a colleague's takes: with a 音色, H3 generates the music together
 * with the voices and the voices come out with a noise bed; without it the background score rose from 3.6 to 4.2).
 * Not when ruled out (无 / 不要 / 没有 … 背景音乐).
 */
export function asksForMusic(prompt: string): boolean {
  return [...prompt.matchAll(/背景音乐|背景乐|配乐|BGM/gi)].some((m) => !/(无|不要|没有|不加|去掉|不需要)\s*$/.test(prompt.slice(Math.max(0, m.index - 4), m.index)));
}
/** The spoken lines of a prompt: a rewrite's <d> lines, else quoted lines and narration after 旁白 / 独白 / 画外音 …：. */
export function spokenText(text: string): string {
  const d = [...text.matchAll(/<d>(?:\s*\[[^\]]*\])?\s*((?:(?!<\/d>)[\s\S])*)<\/d>/g)].map((m) => m[1].trim());
  if (d.length) return d.join("");
  const quoted = [...text.matchAll(/“([^”]*)”|「([^」]*)」/g)].map((m) => m[1] ?? m[2]);
  const narration = [...text.matchAll(/(?:旁白|独白|画外音)[^：:\n“「]{0,40}[：:]\s*([^\n“「]+)/g)].map((m) => m[1].trim());
  return [...quoted, ...narration].join("");
}
/** 字 per second a line can take: above it the colleague's takes (2026-10-27) often lost the last words. */
export const LINE_CHARS_PER_SEC = 3.5;
/** Lines too long for the clip: 字 against the seconds left after Motion's pinned head (~0.9 s), or null when they fit. */
export function linesTooLong(text: string, durationSec: number, motion: boolean): { chars: number; seconds: number } | null {
  const chars = spokenText(text).replace(/[^\p{L}\p{N}]/gu, "").length;
  const seconds = Math.round((durationSec - (motion ? 0.9 : 0)) * 10) / 10;
  return chars > seconds * LINE_CHARS_PER_SEC ? { chars, seconds } : null;
}

/**
 * The hints under a segment's prompt (2026-10-27): 背景音乐 asked for while a 音色 speaks (`prompt`: the user's own text),
 * and lines too long for the clip (`sent`: the text generation sends, the rewrite when it is used).
 */
export function lineHints(o: { prompt: string; sent: string; voiced: boolean; durationSec: number; motion: boolean }): string[] {
  const out: string[] = [];
  if (o.voiced && asksForMusic(o.prompt)) out.push("提示词里写了背景音乐。H3 会把音乐和配音一起生成，配音容易带底噪、听着像有回声；建议这里不写，导出时在「背景音乐」里加。");
  const long = linesTooLong(o.sent, o.durationSec, o.motion);
  if (long) {
    const need = Math.ceil(long.chars / LINE_CHARS_PER_SEC);
    out.push(`台词约 ${long.chars} 字，按每秒 ${LINE_CHARS_PER_SEC} 字要约 ${need} 秒，片段${o.motion ? "除去衔接只剩" : "只有"} ${long.seconds} 秒，结尾可能说不完或被截掉；可以删减台词或加长片段。`);
  }
  return out;
}

/** 图片音色 (design 2026-10-25) of a segment, from the resources the page has. */
export const segVoices = (seg: Segment, resources: Resource[]): RefVoices =>
  refVoices(seg.mode === "ref" ? seg.refs : [], seg.refVoice, (id) => resources.find((r) => r.id === id));

const LEFT_OUT = { deleted: "音色已删除，H3 自动配音", audFull: "音频位已满，H3 自动配音", totFull: "引用已满，H3 自动配音" } as const;
/**
 * The AI 改写 dialog's 音色引用 line: each picture with a 音色 and each 音色 among the references, as its @N, and the
 * <Audio N> it becomes (or why it is left out). `has`: some 音色 is written in.
 */
export function voiceRefSummary(seg: Segment, resources: Resource[]): { has: boolean; line: string } {
  const rv = segVoices(seg, resources);
  const parts: string[] = [];
  let has = false;
  seg.refs.forEach((id, i) => {
    const r = resources.find((x) => x.id === id);
    if (!r) return;
    if (r.type === "voice") {
      has = true;
      parts.push(`@${i + 1} ${voiceShort(r.name)}（Audio ${rv.audios.find((a) => a.refId === id)!.audio}，画外）`);
    } else if (rv.states[id]) {
      const s = rv.states[id];
      if (s.state === "on") has = true;
      parts.push(`@${i + 1} ${baseName(r.name)} → ${s.state === "on" ? `${voiceShort(s.voice!.name)}（Audio ${s.audio}）` : LEFT_OUT[s.state]}`);
    }
  });
  const line = parts.join("；");
  if (has) return { has, line };
  return { has, line: line ? `${line}。没有可用的音色引用，人声由 H3 自动配音。` : "本片段没有音色引用，人声由 H3 自动配音。可在引用素材的图片上选择音色。" };
}

/** Where a 音色 is used: per video, each 引用 segment as 「03 · 阿离_正面」 (a picture's 音色) or 「07 · 直接引用」. */
export function voiceUses(voiceId: string, videos: Video[], segments: Segment[], resources: Resource[]): { video: Video; uses: string[] }[] {
  return videos.map((video) => {
    const segs = segments.filter((s) => s.videoId === video.id).sort((a, b) => a.position - b.position);
    const uses = segs.flatMap((s, i) => {
      if (s.mode !== "ref") return [];
      const pic = s.refs.find((r) => s.refVoice[r] === voiceId);
      if (pic) return [`${segIndex(i)} · ${baseName(resources.find((r) => r.id === pic)?.name ?? "")}`];
      return s.refs.includes(voiceId) ? [`${segIndex(i)} · 直接引用`] : [];
    });
    return { video, uses };
  }).filter((x) => x.uses.length > 0);
}

/** A 音色 card's 「用于 · 雨夜追踪 03、05」 line (or 未使用). */
export const voiceUseLine = (uses: ReturnType<typeof voiceUses>): string =>
  uses.length ? `用于 · ${uses.map((x) => `${x.video.name.split(" · ")[0]} ${x.uses.map((u) => u.slice(0, 2)).join("、")}`).join("；")}` : "未使用";

