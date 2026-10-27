"use client";
import { useEffect, useRef, useState } from "react";
import { clock } from "@/lib/dims";
import { MODE_LABEL, MODE_WORKFLOW, MODEL_LABEL, VIDEO_MODELS, type SegmentMode } from "@/lib/labels";
import { featureOn, resFloorIssue } from "@/lib/recipes";
import { MAX_AUDIO_REFS } from "@/lib/ref-voices";
import type { ActiveJob, Segment } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";
import { api } from "../api";
import { insertToken } from "../ui/insert-token";
import { continuesTake } from "../videos/pick";
import { LiveClip } from "../videos/SegmentPreview";
import { lineHints, outputLabel, segIndex, segmentJobs, segSubjects, segVoices, voiceShort } from "../vm";
import { useGenerate } from "./generate";
import { MIcon, Spin } from "./MIcon";
import { genNote, rwModelName, segBlocker, segStale, segView, staleText, videoSegs, videoShort, voiceBindRows, voiceFull, type SegView } from "./mvm";
import { useM } from "./shell";
import { Note } from "./rows";
import { chipStyle, DANGER, Missing, MSeg, ResThumb, SEG_VIS, Switch, TopBar, TYPE_VIS, useDraft, useOnce } from "./ui";
import { badText, pickedTake } from "./video-vm";

const DURS = [5, 8, 10, 15];
const MODES: SegmentMode[] = ["text", "frames", "ref"];
const PH: Record<SegmentMode, string> = { ref: "用 @1 @2 指代引用素材，例如：@1 撑着 @2 站在雨里…", frames: "描述从首帧到尾帧的运动与变化…", text: "描述画面、运动与镜头…" };
/** Quoted lines: outside 引用 H3 voices them itself (design 「切换到引用模式」). */
const hasQuote = (t: string) => /[“「"][^”」"]+[”」"]/.test(t);
const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
/** A picture's short name in the design: 「阿离_正面立绘.png」 → 阿离. */
const shortName = (n: string) => baseName(n).replace(/_.*$/, "");
const title: React.CSSProperties = { fontWeight: 800, fontSize: 16 };
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, minHeight: 56, padding: "0 12px 0 14px" };
const xBtn: React.CSSProperties = { position: "absolute", right: 0, top: 0, width: 40, height: 40, padding: 0, border: 0, background: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" };
const xDot: React.CSSProperties = { width: 24, height: 24, borderRadius: "50%", background: "color-mix(in srgb,var(--color-neutral-900) 55%,transparent)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" };
const infoBox: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", borderRadius: 10, fontSize: 12, lineHeight: 1.5 };

/** The preview (design ed.pv*): the take, ComfyUI's live preview while sampling, the queue place, or the error. */
function Preview({ seg, view, job }: { seg: Segment; view: SegView; job: ActiveJob | undefined }) {
  const vis = SEG_VIS[view.k];
  const box: React.CSSProperties = { position: "relative", aspectRatio: "16/9", borderRadius: 12, overflow: "hidden", background: view.k === "done" ? "#000" : vis.thBg, color: vis.thFg, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 13 };
  if (view.k === "done" && seg.outputFile) {
    return <div style={box}><video key={seg.outputFile} src={fileUrl(seg.outputFile)!} poster={fileUrl(seg.thumb) ?? undefined} controls playsInline preload="metadata" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></div>;
  }
  if (view.k === "running") {
    const p = job?.preview;
    return (
      <div style={box}>
        {/* Segments preview as an animated mp4 (KJ override), images as a jpeg: a clip needs a video element. */}
        {p && job ? <div style={{ position: "absolute", inset: 0 }}>{p.mime.startsWith("video/") ? <LiveClip src={`/api/jobs/${job.id}/preview?at=${p.at}`} /> : <img src={`/api/jobs/${job.id}/preview?at=${p.at}`} alt="实时预览" style={{ width: "100%", height: "100%", objectFit: "contain" }} />}</div> : <><Spin size={22} /><span>等待 ComfyUI 预览…</span></>}
        <span style={{ position: "absolute", right: 10, top: 10, display: "flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 6, background: "rgba(10,14,20,.72)", color: "#fff", fontSize: 11, fontWeight: 800, letterSpacing: ".06em" }}>
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#8fb3d6" }} />LIVE · {view.progress}%
        </span>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", flexDirection: "column", gap: 6, padding: "8px 12px 10px", background: "rgba(10,14,20,.72)", color: "#fff", fontSize: 11 }}>
          <span>ComfyUI · {p?.total ? `采样 ${p.step}/${p.total} 步` : "准备中"}</span>
          <span style={{ height: 3, borderRadius: 2, background: "color-mix(in srgb,#fff 30%,transparent)", position: "relative" }}>
            <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 2, width: `${view.progress}%`, background: "#8fb3d6" }} />
          </span>
        </div>
      </div>
    );
  }
  if (view.k === "queued") return <div style={box}><Spin size={22} /><span>ComfyUI 排队中{view.queuePos ? ` · 第 ${view.queuePos} 位` : ""}</span></div>;
  if (view.k === "failed") return <div style={box}><MIcon name="x" size={28} /><span style={{ padding: "0 16px", textAlign: "center" }}>生成失败：{seg.error ?? "未知错误"}</span></div>;
  return <div style={box}><MIcon name="film" size={28} /><span>尚未生成</span></div>;
}

/**
 * 片段编辑 (design isSeg): preview, mode, materials with each picture's 音色, prompt with 原文 / 改写稿, settings, and
 * the bottom bar (cost and what is left; 生成 / 终止 / 申请额度). While it generates everything above the bar is locked
 * (closure 03).
 */
export function SegmentScreen({ videoId, segId }: { videoId: string; segId: string }) {
  const m = useM();
  const { state } = m;
  const gen = useGenerate();
  const siblings = videoSegs(state.segments, videoId);
  const index = siblings.findIndex((s) => s.id === segId);
  const seg = m.hidden.has(segId) ? undefined : siblings[index];
  const video = state.videos.find((v) => v.id === videoId);
  const patch = (p: Record<string, unknown>) => m.run(api.patch<{ segment: Segment }>(`/api/segments/${segId}`, p));
  const name = useDraft(seg?.name ?? "", (v) => patch({ name: v.trim() || `片段 ${index + 1}` }), null);
  const prompt = useDraft(seg?.prompt ?? "", (v) => patch({ prompt: v }));
  const rwText = useDraft(seg?.rewrite?.text ?? "", (v) => patch({ rewriteText: v }));
  const submitting = useOnce();
  // References changed (移除, the picker, 撤销): the server renumbered the prompt's @n. Take its text even while the
  // field has focus — iOS keeps it when a button is tapped — so the next keystroke does not save the old numbers.
  const refsKey = seg?.refs.join(",");
  useEffect(() => { if (seg) prompt.sync(seg.prompt); }, [refsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState<"orig" | "rw">("orig");
  const caret = useRef<{ a: number; b: number } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // 返回片段 from the pack page (design rt.back): ?voice=<picture> reopens 选择音色 for it; ?sheet=hist (an upscale's
  // toast or task, round 3) opens 历史版本.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const pic = q.get("voice");
    if (!pic && q.get("sheet") !== "hist") return;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    m.openSheet(pic ? { k: "voice", segId, resId: pic } : { k: "hist", segId });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!seg || !video) return <Missing back={video ? videoShort(video.name) : "视频"} onBack={() => m.go(video ? `/mobile/v/${videoId}` : "/mobile")} text="片段不存在或已删除" />;

  const rewriteOn = featureOn(state.config, "rewrite");
  const view = segView(seg, video, index, state.jobs, { takes: state.takes, rewriteOn, rwStale: segStale(seg, state).length > 0 });
  const vis = SEG_VIS[view.k];
  const jobs = segmentJobs(state.jobs, seg.id);
  const locked = view.k === "running" || view.k === "queued";
  const subjects = segSubjects(seg, state.subjects);
  const rv = segVoices(seg, state.resources);
  const res = (rid: string | null) => (rid ? state.resources.find((r) => r.id === rid) : undefined);
  const rw = rewriteOn ? seg.rewrite : null;
  const useRw = rw?.use === "rw";
  const stale = rw ? segStale(seg, state) : [];
  const ptab = rw ? tab : "orig";
  const rwBusy = m.rwBusy === seg.id;
  const rwModel = rwModelName(m.rwModel, state.config) ?? "AI";
  const bad = badText(seg, video, index);
  const takeCount = state.takes.filter((t) => t.segmentId === seg.id).length;
  const picked = pickedTake(seg, state.takes);
  const upscaling = state.jobs.some((j) => j.kind === "post" && j.targetId === seg.id);
  const opensOnPrev = continuesTake(seg, index, siblings[index - 1]);
  const blocker = segBlocker(seg, { resources: state.resources, subjects: subjects.length, opensOnPrev, rewriteOn, resIssue: resFloorIssue(state.config, seg.mode, seg.model, video.res) });
  const requested = state.quotaRequest?.status === "pending";
  const note = genNote({ view, blocker, dur: seg.durationSec, quota: m.quota, requested, model: MODEL_LABEL[seg.model], workflow: MODE_WORKFLOW[seg.mode], rw: !useRw ? "none" : stale.length ? "stale" : "rw" });
  const durs = DURS.includes(seg.durationSec) ? DURS : [...DURS, seg.durationSec].sort((a, b) => a - b);
  const bind = voiceBindRows(seg, state.resources);
  const playing = m.player.playingId;
  const armed = m.arm === `cx:seg:${seg.id}`;

  const generate = async () => {
    await Promise.all([prompt.settled(), rwText.settled(), name.settled()]);
    await gen.generate(seg.id);
  };
  const cancel = () => m.armOr(`cx:seg:${seg.id}`, () => void m.run(Promise.all(jobs.map((j) => api.post("/api/queue/cancel", { jobId: j.id }))), "已终止 · 预占的额度已释放"));
  const rewrite = async () => {
    await prompt.settled();
    const out = await gen.rewrite(seg.id);
    if (!out) return;
    setTab("rw");
    m.toast(out.rewrite?.use === "rw" ? "改写完成 · 生成将使用改写稿" : "改写完成 · 可在「生成使用」里选改写稿");
  };
  // Closure 01: the server drops the removed material's @n and renumbers the rest; 撤销 puts refs, prompt and 音色 back.
  const removeRef = async (rid: string) => {
    await prompt.settled(); // 撤销 restores the prompt as saved, last keystrokes included
    const cur = m.latest().segments.find((s) => s.id === seg.id) ?? seg;
    const old = { refs: cur.refs, prompt: cur.prompt, refVoice: cur.refVoice };
    const i = cur.refs.indexOf(rid);
    const r = res(rid);
    const out = await patch({ refs: cur.refs.filter((x) => x !== rid) });
    if (!out) return;
    const synced = out.segment.prompt !== old.prompt ? " · 提示词编号已同步" : "";
    m.toast(`已移除 @${i + 1} ${r ? shortName(r.name) : "素材"}${cur.refVoice[rid] ? "及其音色" : ""}${synced}`, { label: "撤销", fn: () => void patch(old) });
  };
  const clearRw = async () => {
    const old = seg.rewrite;
    if (!old || !(await patch({ rewrite: null }))) return;
    setTab("orig");
    m.toast("已清除改写稿 · 生成将使用原文", { label: "撤销", fn: () => void patch({ rewrite: old }) });
  };
  const insert = (tag: string) => {
    if (ptab !== "orig") setTab("orig");
    const v = prompt.value;
    const c = caret.current ?? { a: v.length, b: v.length };
    const { value, caret: at } = insertToken(v, tag, Math.min(c.a, v.length), Math.min(c.b, v.length));
    prompt.set(value);
    caret.current = { a: at, b: at };
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(at, at);
    });
  };

  // The 音色 bar under a picture (design r.vc): its 音色 and <Audio N>, why it is left out, or 选择音色.
  const voiceBar = (rid: string) => {
    const s = rv.states[rid];
    const full = s ? null : voiceFull(seg, rid, state.resources, subjects.length);
    const pick = () => m.openSheet({ k: "voice", segId: seg.id, resId: rid });
    const bg = s?.state === "on" ? "var(--color-accent-100)" : s?.state === "deleted" ? `color-mix(in srgb,${DANGER} 9%,transparent)` : "var(--color-neutral-100)";
    const v = s?.state !== "deleted" ? s?.voice : undefined;
    return (
      <div style={{ margin: 6, minHeight: 40, display: "flex", alignItems: "center", gap: 4, padding: "0 4px", borderRadius: 9, background: bg }}>
        {v ? (
          <>
            <button onClick={() => m.player.toggle(v.id, fileUrl(v.file))} aria-label="试听音色" style={{ width: 32, height: 32, flex: "none", borderRadius: "50%", border: 0, padding: 0, background: "var(--color-surface)", color: "var(--color-accent-800)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name={playing === v.id ? "pause" : "play"} size={13} /></button>
            <button onClick={pick} style={{ flex: 1, minWidth: 0, height: 36, padding: "0 2px", border: 0, background: "none", font: "inherit", fontSize: 12, fontWeight: 700, textAlign: "left", color: "var(--color-neutral-800)", cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{voiceShort(v.name)}</button>
            {!v.description.trim() && <button onClick={() => m.openSheet({ k: "preview", resId: v.id })} title="音色描述为空 · 点击补写" aria-label="补写音色描述" style={{ flex: "none", width: 28, height: 32, padding: 0, border: 0, background: "none", display: "flex", alignItems: "center", justifyContent: "center", color: DANGER, cursor: "pointer" }}><MIcon name="warn" size={13} /></button>}
            {s!.state === "on"
              ? <span style={{ flex: "none", fontSize: 10, fontWeight: 800, padding: "1px 5px", borderRadius: 4, background: "var(--color-accent-800)", color: "var(--color-bg)" }}>A{s!.audio}</span>
              : <span style={{ flex: "none", fontSize: 10, fontWeight: 800, color: DANGER, paddingRight: 2 }}>{s!.state === "audFull" ? "音频已满" : "引用已满"}</span>}
          </>
        ) : s?.state === "deleted" ? (
          <>
            <span style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 4, paddingLeft: 4, fontSize: 11, fontWeight: 700, color: DANGER, whiteSpace: "nowrap" }}><MIcon name="warn" size={13} />音色已删除</span>
            <button onClick={pick} className="m-link" style={{ flex: "none", height: 36, padding: "0 8px", fontSize: 13, fontWeight: 800 }}>重选</button>
          </>
        ) : full ? (
          <span style={{ flex: 1, display: "flex", alignItems: "center", gap: 5, padding: "0 6px", fontSize: 11, color: "var(--color-neutral-600)" }}><MIcon name="mic" size={14} />{rv.audioCount >= MAX_AUDIO_REFS ? `音频位已满 ${MAX_AUDIO_REFS}/${MAX_AUDIO_REFS}` : `引用已满 ${MAX_REFS}/${MAX_REFS}`}</span>
        ) : (
          <button onClick={pick} className="m-link" style={{ flex: 1, height: 36, display: "flex", alignItems: "center", gap: 6, padding: "0 6px", fontSize: 13, fontWeight: 700 }}><MIcon name="mic" size={14} />选择音色</button>
        )}
      </div>
    );
  };
  const refCard = (rid: string, i: number) => {
    const r = res(rid);
    const isA = r?.type === "audio" || r?.type === "voice";
    return (
      <div key={rid} style={{ display: "flex", flexDirection: "column", minWidth: 0, borderRadius: 12, overflow: "hidden", background: "var(--color-surface)", boxShadow: "var(--shadow-sm)" }}>
        <ResThumb r={r ?? { type: "image", thumb: null }} icon={isA ? 0 : 28} style={{ aspectRatio: "4/3", ...(r ? {} : { background: `color-mix(in srgb,${DANGER} 8%,var(--color-surface))`, color: DANGER }) }}>
          {r && isA && (
            <button onClick={() => m.player.toggle(rid, fileUrl(r.file))} aria-label="试听" style={{ position: "relative", width: 44, height: 44, borderRadius: "50%", border: 0, background: "var(--color-surface)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "var(--shadow-sm)", cursor: "pointer" }}>
              <MIcon name={playing === rid ? "pause" : "play"} size={16} />
            </button>
          )}
          <span style={{ position: "absolute", left: 6, top: 6, fontWeight: 800, fontSize: 12, padding: "1px 6px", borderRadius: 5, background: "var(--color-accent)", color: "var(--color-surface)" }}>@{i + 1}</span>
          <button onClick={() => void removeRef(rid)} aria-label={`移除 @${i + 1}`} style={xBtn}><span style={xDot}><MIcon name="x" size={13} w={2} /></span></button>
        </ResThumb>
        <div style={{ padding: "7px 9px 0", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r ? baseName(r.name) : "素材已删除"}</div>
        {!r && <div style={{ padding: "2px 9px 9px", fontSize: 11, lineHeight: 1.4, color: DANGER }}>已从资源包删除 · 移除后可生成</div>}
        {r && isA && <div style={{ padding: "2px 9px 9px", fontSize: 11, color: "var(--color-neutral-600)" }}>{r.type === "voice" ? "音色 · 画外" : "音频"} · {clock(r.durationSec ?? 0)}</div>}
        {r?.type === "image" && voiceBar(rid)}
        {r?.type === "video" && <div style={{ height: 9 }} />}
      </div>
    );
  };
  const frameSlot = (slot: "first" | "last", col: number) => {
    const rid = slot === "first" ? seg.firstRes : seg.lastRes;
    const r = res(rid);
    const missing = !!rid && !r;
    const label = slot === "first" ? (opensOnPrev ? "首帧 · 由上一片段末尾代替" : "首帧") : "尾帧 · 可选";
    return (
      <div style={{ gridRow: 1, gridColumn: col, display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-neutral-700)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
        <div style={{ position: "relative" }}>
          <button onClick={() => m.openSheet({ k: "pick", segId: seg.id, slot })} aria-label={`选择${slot === "first" ? "首帧" : "尾帧"}`}
            style={{ position: "relative", width: "100%", aspectRatio: "16/9", padding: 0, borderRadius: 10, border: `1.5px ${r ? "solid" : "dashed"} ${missing ? DANGER : r ? "var(--color-divider)" : "var(--color-neutral-400)"}`, background: r ? TYPE_VIS.image.bg : "var(--color-surface)", color: missing ? DANGER : r ? TYPE_VIS.image.fg : "var(--color-neutral-600)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, font: "inherit", fontSize: 12, cursor: "pointer", overflow: "hidden" }}>
            {r?.thumb
              ? <img src={fileUrl(r.thumb)!} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
              : <><MIcon name={missing ? "warn" : "image"} size={r ? 24 : 20} /><span style={{ fontWeight: 600 }}>{missing ? "图片已删除 · 重选" : r ? "" : "选择图片"}</span></>}
          </button>
          {rid && <button onClick={() => void patch(slot === "first" ? { firstRes: null } : { lastRes: null })} aria-label="清除" style={{ ...xBtn, width: 36, height: 36 }}><span style={{ ...xDot, width: 22, height: 22 }}><MIcon name="x" size={13} w={2} /></span></button>}
        </div>
        <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r ? baseName(r.name) : ""}</span>
      </div>
    );
  };
  const chips = seg.mode === "ref" && ptab === "orig" ? seg.refs.map((rid, i) => ({ at: `@${i + 1}`, name: shortName(res(rid)?.name ?? "已删除") })) : [];
  const toggles = [
    { label: "人脸修复", sub: "生成后修复增强画面中的人脸", on: seg.faceFix, dis: false, toggle: () => void patch({ faceFix: !seg.faceFix }) },
    { label: "Motion 衔接前一片段", sub: index === 0 ? "第一个片段没有前一片段" : "延续上一片段末尾的运动", on: index > 0 && seg.motion, dis: index === 0, toggle: () => void patch({ motion: !seg.motion }) },
  ];

  return (
    <>
      <TopBar back={videoShort(video.name)} onBack={() => m.go(`/mobile/v/${videoId}`)} title={<><span style={{ color: "var(--color-accent-700)" }}>{segIndex(index)}</span> {seg.name}</>}
        right={<button className="m-link" onClick={() => m.openSheet({ k: "segMore", segId: seg.id })} aria-label="片段操作" style={{ flex: "none", width: 96, height: 44, display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: 10 }}><MIcon name="more" size={22} w={2.2} /></button>} />
      <div className="m-scroll" style={{ padding: "14px 16px 24px", display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Preview seg={seg} view={view} job={jobs[0]} />
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--color-neutral-600)" }}>
            <span style={chipStyle(vis.chipBg, vis.chipFg)}>{view.label}</span>
            {view.modified && <span style={chipStyle(`color-mix(in srgb,${DANGER} 12%,transparent)`, DANGER)}>已修改 · 未重新生成</span>}
            <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{outputLabel(video)} · {seg.durationSec} 秒 · {MODEL_LABEL[seg.model]}</span>
          </div>
          {locked && <div style={{ ...infoBox, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)" }}><MIcon name="info" size={14} /><span style={{ flex: 1 }}>生成中，参数已锁定，保证成片与设置一致。终止后可修改。</span></div>}
          {bad && <Note tone="danger">{bad}</Note>}
          {takeCount > 0 && (
            <button onClick={() => m.openSheet({ k: "hist", segId: seg.id })} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 48, padding: "0 12px", border: 0, borderRadius: 10, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
              <span style={{ flex: "none", display: "flex", color: "var(--color-accent-700)" }}><MIcon name="layers" size={18} /></span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700 }}>历史版本 · {takeCount} 个</span>
              <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{upscaling ? "超分排队中 · " : ""}{picked ? `拼接用 ${picked.label}` : ""}</span>
              <span style={{ color: "var(--color-neutral-500)" }}><MIcon name="fwd" size={18} /></span>
            </button>
          )}
        </div>

        <div aria-disabled={locked} style={{ display: "flex", flexDirection: "column", gap: 18, pointerEvents: locked ? "none" : "auto", opacity: locked ? 0.5 : 1 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <input className="m-field" aria-label="片段名称" placeholder="片段名称" value={name.value} onChange={(e) => name.set(e.target.value)} onFocus={name.onFocus} onBlur={name.onBlur} style={{ width: "100%", minHeight: 44, padding: "0 12px", fontWeight: 700 }} />
            <MSeg value={seg.mode} onChange={(mode) => void patch({ mode })} options={MODES.map((k) => ({ value: k, label: <><MIcon name={k} size={14} />{MODE_LABEL[k]}</> }))} />
          </div>

          {seg.mode === "ref" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ ...title, flex: 1 }}>引用素材</span>
                <span style={{ fontSize: 12, color: subjects.length + rv.total >= MAX_REFS ? DANGER : "var(--color-neutral-700)" }}>引用 <b>{subjects.length + rv.total}</b>/{MAX_REFS}</span>
                <span style={{ fontSize: 12, color: rv.audioCount >= MAX_AUDIO_REFS ? DANGER : "var(--color-neutral-700)" }}>音频 <b>{rv.audioCount}</b>/{MAX_AUDIO_REFS}</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 }}>
                {seg.refs.map(refCard)}
                <button onClick={() => m.openSheet({ k: "pick", segId: seg.id, slot: "ref" })} style={{ minHeight: 150, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, border: "1.5px dashed var(--color-neutral-400)", background: "none", font: "inherit", fontSize: 14, fontWeight: 700, color: "var(--color-accent-700)", cursor: "pointer" }}><MIcon name="plus" size={20} /><span>添加素材</span></button>
              </div>
              {bind.show && (
                <div style={{ display: "flex", flexDirection: "column", gap: 7, padding: "11px 12px", borderRadius: 12, background: "var(--color-neutral-100)", border: "1px solid var(--color-divider)" }}>
                  <span style={{ fontSize: 12, fontWeight: 800, color: "var(--color-neutral-700)" }}>音色绑定 · 写入提示词</span>
                  {bind.rows.map((b) => (
                    <div key={b.at} style={{ display: "flex", alignItems: "baseline", gap: 6, fontSize: 13, lineHeight: 1.45 }}>
                      <b style={{ flex: "none", color: "var(--color-accent-700)" }}>{b.at}</b>
                      <span style={{ flex: 1, minWidth: 0 }}>{b.who} → <span style={{ fontWeight: 700, color: b.ok ? "var(--color-text)" : DANGER }}>{b.to}</span></span>
                      <span style={{ flex: "none", fontSize: 11, color: "var(--color-neutral-600)" }}>{b.audio}</span>
                    </div>
                  ))}
                  <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>{bind.note}</span>
                </div>
              )}
            </div>
          )}

          {seg.mode === "frames" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <span style={title}>首尾帧</span>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 20px minmax(0,1fr)", gap: 6, alignItems: "center" }}>
                {frameSlot("first", 1)}
                <div style={{ gridRow: 1, gridColumn: 2, color: "var(--color-neutral-500)", display: "flex", justifyContent: "center" }}><MIcon name="arrow" size={16} /></div>
                {frameSlot("last", 3)}
              </div>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 36 }}>
              <span style={title}>提示词</span>
              {rw && <MSeg small value={ptab} onChange={setTab} options={[{ value: "orig", label: "原文", dot: !useRw }, { value: "rw", label: "改写稿", dot: useRw }]} />}
              <span style={{ flex: 1 }} />
              {rewriteOn && <button className="btn btn-secondary" onClick={() => void rewrite()} disabled={!!m.rwBusy || !prompt.value.trim()} title="基于原文、素材和音色改写" style={{ minHeight: 36, fontSize: 13, padding: "6px 12px", gap: 5 }}><MIcon name="sparkle" size={14} />AI 改写</button>}
              {rewriteOn && <button onClick={() => m.openSheet({ k: "rwopt", segId: seg.id })} aria-label="改写模型与指令" style={{ flex: "none", width: 36, height: 36, padding: 0, borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)", color: "var(--color-neutral-700)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="sliders" size={16} /></button>}
            </div>
            {chips.length > 0 && (
              <div className="m-hscroll" style={{ alignItems: "center", paddingBottom: 2 }}>
                <span style={{ flex: "none", fontSize: 12, color: "var(--color-neutral-600)" }}>插入</span>
                {chips.map((c) => (
                  <button key={c.at} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(c.at)} style={{ flex: "none", display: "flex", alignItems: "center", gap: 4, height: 34, padding: "0 11px", borderRadius: 17, border: "1px solid var(--color-divider)", background: "var(--color-surface)", font: "inherit", fontSize: 13, color: "var(--color-text)", whiteSpace: "nowrap", cursor: "pointer" }}>
                    <b style={{ color: "var(--color-accent-700)" }}>{c.at}</b>{c.name}
                  </button>
                ))}
              </div>
            )}
            <div style={{ position: "relative" }}>
              {ptab === "orig" ? (
                <textarea ref={box} className="input" aria-label="提示词原文" placeholder={PH[seg.mode]} value={prompt.value} onFocus={prompt.onFocus} onBlur={prompt.onBlur}
                  onChange={(e) => { prompt.set(e.target.value); caret.current = { a: e.target.selectionStart, b: e.target.selectionEnd }; }}
                  onSelect={(e) => { caret.current = { a: e.currentTarget.selectionStart, b: e.currentTarget.selectionEnd }; }}
                  style={{ width: "100%", boxSizing: "border-box", minHeight: 128, lineHeight: 1.55 }} />
              ) : (
                <textarea className="input" aria-label="改写稿" value={rwText.value} onChange={(e) => rwText.set(e.target.value)} onFocus={rwText.onFocus} onBlur={rwText.onBlur}
                  style={{ width: "100%", boxSizing: "border-box", minHeight: 200, lineHeight: 1.55, background: "var(--color-accent-100)" }} />
              )}
              {rwBusy && <div style={{ position: "absolute", inset: 0, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 82%,transparent)", fontSize: 13, fontWeight: 600, color: "var(--color-accent-700)" }}><Spin size={16} />{rwModel} 改写中…</div>}
            </div>
            {rw && stale.length > 0 && !rwBusy && (
              <div style={{ ...infoBox, padding: "9px 10px 9px 12px", background: "var(--color-accent-100)", color: "var(--color-accent-800)" }}>
                <MIcon name="warn" size={13} /><span style={{ flex: 1 }}>改写稿已过期：{staleText(stale)}。重新改写后才会生效。</span>
                <button onClick={() => void rewrite()} style={{ flex: "none", height: 36, padding: "0 10px", borderRadius: 8, border: 0, background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-accent-800)", cursor: "pointer" }}>重新改写</button>
              </div>
            )}
            {rw && (
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 13, color: "var(--color-neutral-700)" }}>生成使用</span>
                <MSeg small value={rw.use} onChange={(u) => void patch({ rewriteUse: u })} options={[{ value: "orig", label: "原文" }, { value: "rw", label: "改写稿" }]} />
                <span style={{ flex: 1 }} />
                <button onClick={() => void clearRw()} style={{ height: 36, padding: "0 4px", border: 0, background: "none", font: "inherit", fontSize: 13, color: "var(--color-neutral-700)", cursor: "pointer" }}>清除改写稿</button>
              </div>
            )}
            {seg.mode !== "ref" && !seg.swDismiss && hasQuote(prompt.value) && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px", borderRadius: 10, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, lineHeight: 1.5 }}>
                <div style={{ display: "flex", gap: 6 }}><span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="info" size={14} /></span><span>提示词里有台词。当前模式由 H3 自动配音，声音不可控；要固定音色，请切换到引用模式，在人物图片上选择音色。</span></div>
                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <button onClick={() => void patch({ swDismiss: true })} style={{ height: 36, padding: "0 12px", border: 0, borderRadius: 8, background: "none", font: "inherit", fontSize: 13, color: "var(--color-accent-800)", cursor: "pointer" }}>不再提示</button>
                  <button onClick={async () => { if (await patch({ mode: "ref" })) m.toast("已切换到引用模式 · 在人物图片上选择音色"); }} style={{ height: 36, padding: "0 12px", border: 0, borderRadius: 8, background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-accent-800)", cursor: "pointer" }}>切换到引用模式</button>
                </div>
              </div>
            )}
            {lineHints({ prompt: prompt.value, sent: useRw && rw?.text.trim() ? rw.text : prompt.value, voiced: seg.mode === "ref" && rv.audios.some((a) => a.kind !== "audio"), durationSec: seg.durationSec, motion: index > 0 && seg.motion }).map((h) => (
              <div key={h.slice(0, 8)} style={{ display: "flex", gap: 6, padding: "10px 12px", borderRadius: 10, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, lineHeight: 1.5 }}>
                <span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="info" size={14} /></span><span>{h}</span>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)" }}>
            <div style={row}><span style={{ flex: 1, fontSize: 15 }}>时长</span><MSeg small value={seg.durationSec} onChange={(d) => void patch({ durationSec: d })} options={durs.map((d) => ({ value: d, label: `${d}s` }))} /></div>
            <div style={{ ...row, borderTop: "1px solid var(--color-divider)" }}>
              <span style={{ flex: 1, fontSize: 15 }}>模型</span>
              <select className="m-field" aria-label="模型" value={seg.model} onChange={(e) => void patch({ model: e.target.value })} style={{ minHeight: 40, padding: "0 10px", borderRadius: 8 }}>
                {VIDEO_MODELS.map((v) => <option key={v} value={v}>{MODEL_LABEL[v]}</option>)}
              </select>
            </div>
            {toggles.map((t) => (
              <div key={t.label} style={{ ...row, padding: "6px 12px 6px 14px", borderTop: "1px solid var(--color-divider)", opacity: t.dis ? 0.45 : 1 }}>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}><span style={{ fontSize: 15 }}>{t.label}</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{t.sub}</span></div>
                <Switch on={t.on} onClick={t.toggle} disabled={t.dis} label={t.label} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 12, padding: "10px 16px max(env(safe-area-inset-bottom), 8px)", borderTop: "1px solid var(--color-divider)", background: "var(--color-bg)" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: note.tone === "danger" ? DANGER : note.tone === "muted" ? "var(--color-neutral-700)" : "var(--color-text)" }}>{note.note1}</span>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{note.note2}</span>
        </div>
        {locked && <button className="btn btn-secondary" onClick={cancel} style={{ minHeight: 48, padding: "0 18px", fontSize: 15, gap: 6, color: armed ? DANGER : "var(--color-neutral-800)" }}><MIcon name="stop" size={13} />{armed ? "确认终止" : "终止"}</button>}
        {!locked && note.over && <button className="btn btn-secondary" onClick={() => m.openSheet({ k: "quota" })} disabled={requested} style={{ minHeight: 48, padding: "0 18px", fontSize: 15 }}>{requested ? "已申请额度" : "申请额度"}</button>}
        {!locked && !note.over && (
          <button className="btn btn-primary" onClick={() => void submitting.once(generate)} disabled={!!blocker || !!m.rwBusy || submitting.busy} style={{ minHeight: 48, padding: "0 22px", fontSize: 15, gap: 6 }}>
            {submitting.busy ? <Spin size={17} /> : <MIcon name="sparkle" size={17} />}{submitting.busy ? "提交中…" : seg.status === "done" ? "重新生成" : seg.status === "failed" ? "重试" : "生成"}
          </button>
        )}
      </div>
    </>
  );
}
