import { clock, dimsLabel, videoDims } from "@/lib/dims";
import { TYPE_LABEL } from "@/lib/labels";
import type { ActiveJob, Resource, Segment, Video } from "@/lib/types";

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
export const segIndex = (i: number): string => String(i + 1).padStart(2, "0");
export const videoSummary = (segs: Segment[]): string =>
  `${segs.length} 个片段 · 已完成 ${segs.filter((s) => s.status === "done").length} · ${clock(segs.reduce((a, s) => a + s.durationSec, 0))}`;
export const packCounts = (res: Resource[]): string =>
  (["image", "video", "audio"] as const).map((t) => `${TYPE_LABEL[t]} ${res.filter((r) => r.type === t).length}`).join(" · ");
export const isStale = (seg: Segment, video: Video): boolean =>
  seg.status === "done" && !!seg.genDims && seg.genDims !== dimsLabel(videoDims(video.ratio, video.res));

export function exportCheck(segs: Segment[], video: Video, selected: string[]) {
  const chosen = selected.map((id) => segs.find((s) => s.id === id)).filter((s): s is Segment => !!s && s.status === "done");
  const mismatch = chosen.some((s) => isStale(s, video));
  return { chosen, mismatch, blocked: !chosen.length || mismatch, totalSec: chosen.reduce((a, s) => a + s.durationSec, 0) };
}

export type QueueTask = { jobId: string; name: string; kind: string; where: string; wf: string; pid: string; stateLabel: string; stateClass: string; progress: number; isHead: boolean };
const KIND = { segment: "片段", image: "图片", tts: "音频" } as const;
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

export function segRefs(s: Segment): string[] {
  return s.mode === "frames" ? [s.firstRes, s.lastRes].filter((x): x is string => !!x) : s.mode === "ref" ? s.refs : [];
}
export function resourceUsage(resId: string, videos: Video[], segs: Segment[]): string[] {
  const out: string[] = [];
  for (const v of videos) {
    const vs = segs.filter((s) => s.videoId === v.id).sort((a, b) => a.position - b.position);
    vs.forEach((s, i) => {
      if (segRefs(s).includes(resId)) out.push(`${v.name.split(" · ")[0]} · ${segIndex(i)}`);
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
