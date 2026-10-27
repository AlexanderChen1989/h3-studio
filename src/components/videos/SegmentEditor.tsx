"use client";
import { useEffect, useRef, useState } from "react";
import { SEG_MAX_SEC, SEG_MIN_SEC } from "@/lib/dims";
import { MODE_LABEL, MODE_WORKFLOW, MODEL_LABEL, VIDEO_MODELS, type SegmentMode, type VideoModel } from "@/lib/labels";
import { MAX_AUDIO_REFS, voiceSig } from "@/lib/ref-voices";
import { pictureDescs, rewriteChanges } from "@/lib/rewrite-inputs";
import { featureOn, resFloorIssue, segmentWorkflowName, SUGGESTED_RES_768 } from "@/lib/recipes";
import { connects } from "@/lib/video-settings";
import type { MemoryRisk } from "@/lib/comfy/memory";
import type { Segment, Video } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";
import { api } from "../api";
import { useWb } from "../ctx";
import { EditableText } from "../ui/EditableText";
import { Icon } from "../ui/Icon";
import { PrimaryButton } from "../ui/PrimaryButton";
import { Seg } from "../ui/Seg";
import { AudioChip } from "../ui/AudioChip";
import { Thumb } from "../ui/Thumb";
import { useAudio } from "../ui/useAudio";
import { lineHints, picOrder, segIndex, segmentJobs, segStatus, segSubjects, segVoices, takeHistory, tildeInLine, voiceShort } from "../vm";
import { MemoryRiskDialog } from "./MemoryRiskDialog";
import { cantGenerate, continuesTake } from "./pick";
import { RewriteBusy, RewriteDialog, RewriteNotes, StaleNote, StaleRewriteDialog, type RewriteEdit } from "./RewriteDialog";
import { SegmentPreview } from "./SegmentPreview";
import { VoicePickDialog } from "./VoicePickDialog";

const PROMPT_LABEL: Record<SegmentMode, string> = { text: "提示词", frames: "运动 / 镜头描述", ref: "提示词" };
const PROMPT_PH: Record<SegmentMode, string> = { text: "描述画面、主体、动作与镜头运动…", frames: "描述首帧到尾帧之间的运动与镜头变化…", ref: "用 @1 @2 指代引用素材，例如：@1 在 @2 的场景中奔跑" };
const DURS = [5, 8, 10, 15];
const WARN = "var(--color-danger,#b4443c)";
/** Quoted lines in a prompt: H3 voices them itself outside 引用 (design 2026-10-25, 切换到引用模式). */
const hasQuote = (t: string) => /[“「"][^”」"]+[”」"]/.test(t);

/** `vertical`: the segment list runs top to bottom (layout B), so moving is up / down. `onSelect`: open another segment (a copy). */
type Props = { video: Video; seg: Segment; index: number; slot: "first" | "last" | null; setSlot: (s: "first" | "last" | null) => void; onDeleted: () => void; onSelect: (id: string) => void; vertical?: boolean };

export function SegmentEditor({ video, seg, index, slot, setSlot, onDeleted, onSelect, vertical }: Props) {
  const { state, run, toast, open, optimistic } = useWb();
  const player = useAudio();
  const [vpick, setVpick] = useState<string | null>(null);
  const models = state.config.models.map((m) => m.name);
  const [rwModel, setRwModel] = useState(state.config.rwModel || models[0] || "");
  const [busy, setBusy] = useState(false);
  const [rwOpen, setRwOpen] = useState(false);
  const [tab, setTab] = useState<"orig" | "rw">("orig");
  const [submitting, setSubmitting] = useState(false);
  const [staleAsk, setStaleAsk] = useState(false);
  const [memAsk, setMemAsk] = useState<{ risk: MemoryRisk; orig: boolean } | null>(null);
  const [custom, setCustom] = useState(!DURS.includes(seg.durationSec));
  const [durDraft, setDurDraft] = useState(String(seg.durationSec));
  useEffect(() => { setCustom(!DURS.includes(seg.durationSec)); setDurDraft(String(seg.durationSec)); }, [seg.id, seg.durationSec]);
  const st = segStatus(seg);
  const hist = takeHistory(state.takes.filter((t) => t.segmentId === seg.id), seg);
  // 全局主体 (design v27) left the UI on 2026-10-25 (moved into each segment's references); none remain after that migration.
  const on = segSubjects(seg, state.subjects);
  // 图片音色 (design 2026-10-25): a picture's 音色 is an audio reference of its own, so it counts toward H3's limits.
  const rv = segVoices(seg, state.resources);
  const refTotal = on.length + rv.total;
  const insertPrompt = useRef<((text: string) => void) | null>(null);
  // Each 生成 queues one more generation (as in ComfyUI): the one executing, then those waiting behind it.
  const [job, ...queuedJobs] = segmentJobs(state.jobs, seg.id);
  const res = (id: string | null) => (id ? state.resources.find((r) => r.id === id) : undefined);
  const order = picOrder(seg, state.subjects);
  const siblings = state.segments.filter((s) => s.videoId === seg.videoId).sort((a, b) => a.position - b.position);
  const prevSeg = siblings[index - 1];
  // 首尾帧 + Motion: the previous take's tail opens the clip in place of the first frame (submit skips it).
  const opensOnPrev = continuesTake(seg, index, prevSeg);
  // A change shows at once and stays until the refresh after its save (a slow link took seconds to show a 时长 tap).
  const shown = (p: Partial<Segment> & RewriteEdit) => {
    const { rewriteText: _t, rewriteUse: _u, rewriteCurrent: _c, ...fields } = p;
    return optimistic(seg.id, fields);
  };
  const patch = (p: Partial<Segment> & RewriteEdit) => {
    const done = shown(p);
    return api.patch(`/api/segments/${seg.id}`, p).then(() => run(Promise.resolve())).finally(done);
  };
  // 改写 / 复制改写指令 read the saved prompt, and their click blurs the prompt box first: wait for that save.
  const promptSave = useRef<Promise<unknown>>(Promise.resolve());
  const commitPrompt = (prompt: string) => {
    const p = patch({ prompt });
    promptSave.current = p.catch(() => undefined);
    return p;
  };
  const patchRun = (p: Partial<Segment> & RewriteEdit) => {
    const done = shown(p);
    return run(api.patch(`/api/segments/${seg.id}`, p)).finally(done);
  };
  const rewriteOn = featureOn(state.config, "rewrite");
  const rw = rewriteOn ? seg.rewrite : null;
  const useRw = rw?.use === "rw";
  // 改写稿已过期: the materials changed since the rewrite, which still describes the old ones.
  const stale = rw ? rewriteChanges(seg, on.map((s) => s.resId), connects(seg, index), voiceSig(rv), pictureDescs(seg, (id) => state.resources.find((r) => r.id === id))) : [];
  // 原始 / 改写 tabs (design v21) appear once there is a rewrite (or one is running).
  const rwTab = rewriteOn && (rw || busy) ? tab : "orig";
  // 输入顺序 · 点击插入 (design v28) writes into the original prompt; from 改写 it switches over and inserts once the box is back.
  const pendingInsert = useRef<string | null>(null);
  const insertRef = (tag: string) => {
    if (rwTab === "orig") return insertPrompt.current?.(tag);
    pendingInsert.current = tag;
    setTab("orig");
  };
  useEffect(() => {
    if (rwTab !== "orig" || pendingInsert.current === null) return;
    insertPrompt.current?.(pendingInsert.current);
    pendingInsert.current = null;
  }, [rwTab]);
  const wfName = segmentWorkflowName(state.config, seg.mode, seg.model);
  // A 768p workflow below its floor (design 2026-10-26): the video's size has to change first.
  const resIssue = resFloorIssue(state.config, seg.mode, seg.model, video.res);
  const submit = async (orig = false) => {
    if (submitting) return;
    setSubmitting(true);
    await run(api.post(`/api/segments/${seg.id}/generate`, orig ? { prompt: "orig" } : {}), `已提交至 ComfyUI · ${MODE_WORKFLOW[seg.mode]} · 使用${useRw && !orig ? "改写" : "原始"}提示词`);
    setSubmitting(false);
  };
  // 内存风险: when comparable segments took the machine near its RAM limit, the user decides (no answer: just go).
  const checkedSubmit = async (orig = false) => {
    const { risk } = await api.get<{ risk: MemoryRisk | null }>(`/api/segments/${seg.id}/memory-risk`).catch(() => ({ risk: null }));
    if (risk) setMemAsk({ risk, orig });
    else await submit(orig);
  };
  // A rewrite written for other materials is never used silently: ask first.
  const generate = () => (useRw && stale.length ? setStaleAsk(true) : void checkedSubmit());
  const staleChoice = async (c: "rewrite" | "orig" | "keep") => {
    setStaleAsk(false);
    if (c === "orig") return checkedSubmit(true);
    if (c === "keep") {
      if (await run(api.patch(`/api/segments/${seg.id}`, { rewriteCurrent: true }))) await checkedSubmit();
      return;
    }
    setTab("rw");
    if (await rewrite()) await checkedSubmit();
  };
  const cancel = () => job && run(api.post("/api/queue/cancel", { jobId: job.id }), "已向 ComfyUI 发送终止请求");
  const cancelQueued = () => run(Promise.all(queuedJobs.map((j) => api.post("/api/queue/cancel", { jobId: j.id }))), `已取消排队中的 ${queuedJobs.length} 个生成`);
  const rewrite = async () => {
    if (!rwModel) {
      toast("还没有可用的改写模型，请管理员在后台「配置管理 → 模型管理」中添加");
      return false;
    }
    setBusy(true);
    await promptSave.current;
    const out = await run(api.post(`/api/segments/${seg.id}/rewrite`, { model: rwModel }), "改写完成");
    setBusy(false);
    return !!out;
  };
  const remove = async () => {
    if (!confirm(`删除片段「${seg.name}」？${seg.status === "running" ? "正在进行的生成会被终止。" : ""}`)) return;
    if (await run(api.del(`/api/segments/${seg.id}`), "已删除片段")) onDeleted();
  };
  const move = (by: -1 | 1) => run(api.post(`/api/segments/${seg.id}/move`, { by }), `片段已移到第 ${segIndex(index + by)} 位`);
  const duplicate = async () => {
    const out = await run(api.post<{ segment: Segment }>(`/api/segments/${seg.id}/duplicate`), `已复制为片段 ${segIndex(index + 1)} · 素材、图片音色、提示词一并复制`);
    if (out) onSelect(out.segment.id);
  };
  const dropVoice = (id: string) => void patchRun({ refVoice: Object.fromEntries(Object.entries(seg.refVoice).filter(([r]) => r !== id)) });
  // The 音色 chip under a picture (design 2026-10-25): which voice its person speaks with, and whether H3 gets it.
  const chip = { display: "flex", alignItems: "center", gap: 4, minHeight: 24, padding: "0 4px", borderRadius: 6, fontSize: 11, minWidth: 0 } as const;
  const pictureVoice = (id: string) => {
    const s = rv.states[id];
    if (!s) {
      const full = rv.audioCount >= MAX_AUDIO_REFS ? `音频位已满 ${rv.audioCount}/${MAX_AUDIO_REFS}` : refTotal >= MAX_REFS ? `引用已满 ${refTotal}/${MAX_REFS}` : null;
      return full
        ? <span title="先移除一段音频或一个素材，才能给这张图片选择音色" style={{ ...chip, border: "1px dashed var(--color-divider)", color: "var(--color-neutral-500)" }}><Icon name="mic" size={12} />{full}</span>
        : <button onClick={() => setVpick(id)} title="选择这张图片里人物的音色" style={{ ...chip, border: "1px dashed var(--color-neutral-400)", background: "none", fontFamily: "inherit", color: "var(--color-neutral-700)", cursor: "pointer" }}><Icon name="mic" size={12} />选择音色</button>;
    }
    if (s.state === "deleted" || !s.voice) {
      return (
        <span style={{ ...chip, border: `1px solid ${WARN}`, color: WARN }}>
          <Icon name="warn" size={12} /><span style={{ flex: 1 }}>音色已删除</span>
          <button className="btn btn-ghost" onClick={() => setVpick(id)} style={{ fontSize: 11, padding: "0 4px", minHeight: 20, color: WARN }}>重选</button>
        </span>
      );
    }
    const v = s.voice;
    const on = s.state === "on";
    const over = s.state === "audFull" ? "音频已满" : "引用已满";
    return (
      <span style={{ ...chip, border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-neutral-100)" }}>
        <button onClick={() => player.toggle(v.id, fileUrl(v.file))} title="试听" style={{ display: "flex", padding: 0, border: 0, background: "none", color: "var(--color-accent-800)", cursor: "pointer" }}><Icon name={player.playingId === v.id ? "pause" : "play"} size={12} /></button>
        <button onClick={() => setVpick(id)} title={`${v.name} · 点击更换`} style={{ flex: 1, minWidth: 0, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", cursor: "pointer" }}>{voiceShort(v.name)}</button>
        {!v.description.trim() && <span title="音色描述为空，效果会变差" style={{ display: "flex", color: WARN }}><Icon name="warn" size={12} /></span>}
        {on ? <span title="作为本片段音频引用" style={{ fontSize: 9, fontWeight: 700, padding: "0 4px", borderRadius: 3, background: "var(--color-accent-800)", color: "#fff" }}>A{s.audio}</span>
          : <span title={`${over}，本片段用不上这个音色`} style={{ fontSize: 9, fontWeight: 700, color: WARN, whiteSpace: "nowrap" }}>{over}</span>}
        <button onClick={() => dropVoice(id)} title="移除音色" style={{ display: "flex", padding: 0, border: 0, background: "none", color: "var(--color-neutral-600)", cursor: "pointer" }}><Icon name="x" size={11} /></button>
      </span>
    );
  };
  const commitDur = (raw: string) => {
    const n = Math.min(SEG_MAX_SEC, Math.max(SEG_MIN_SEC, Math.round(Number(raw) || 5)));
    setDurDraft(String(n));
    if (n !== seg.durationSec) void patchRun({ durationSec: n });
  };
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", marginBottom: "var(--space-4)", flexWrap: "wrap" }}>
        <span style={{ fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 28, color: "var(--color-accent-700)" }}>{segIndex(index)}</span>
        <EditableText key={seg.id} value={seg.name} onCommit={(name) => patch({ name })} emptyFallback={`片段 ${index + 1}`} className="input hov-border"
          style={{ width: 220, fontFamily: "var(--font-heading)", fontSize: 18, fontWeight: 600, background: "transparent", borderColor: "transparent" }} />
        <span className={st.tagClass}>{st.label}</span>
        {hist.count > 0 && (
          <button className="btn btn-ghost" onClick={() => open({ kind: "hist", segId: seg.id })} title="查看并选择拼接使用的版本" style={{ fontSize: 12, padding: "3px 8px", minHeight: 28, gap: 6 }}>
            <Icon name="film" />历史 {hist.count} · 使用 {hist.pickLabel}
          </button>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 2, padding: 2, borderRadius: 7, border: "1px solid var(--color-divider)", background: "var(--color-surface)" }}>
          <button className="btn btn-ghost btn-icon" onClick={() => void move(-1)} disabled={index === 0} title="前移一位" style={{ width: 28, height: 28 }}><Icon name={vertical ? "up" : "back"} size={15} /></button>
          <button className="btn btn-ghost btn-icon" onClick={() => void move(1)} disabled={index >= siblings.length - 1} title="后移一位" style={{ width: 28, height: 28 }}><Icon name={vertical ? "down" : "fwd"} size={15} /></button>
          <span style={{ width: 1, height: 16, background: "var(--color-divider)" }} />
          <button className="btn btn-ghost" onClick={() => void duplicate()} title="复制片段：素材、图片音色、提示词与参数一并复制，插在当前片段之后" style={{ fontSize: 12, padding: "3px 8px", minHeight: 28, gap: 5 }}><Icon name="copy" size={14} />复制片段</button>
        </div>
        <Seg<SegmentMode> value={seg.mode} onChange={(mode) => { setSlot(null); void patchRun({ mode }); }} style={{ marginLeft: "auto" }}
          options={(["text", "frames", "ref"] as const).map((m) => ({ value: m, label: <><Icon name={m} size={14} />{MODE_LABEL[m]}</> }))} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: "var(--space-6)", alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)", minWidth: 0 }}>
          {seg.mode === "frames" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: "var(--space-2)", alignItems: "center" }}>
              {(["first", "last"] as const).map((k, i) => {
                const r = res(k === "first" ? seg.firstRes : seg.lastRes);
                const focused = slot === k;
                const label = k === "first" ? "首帧" : "尾帧";
                return (
                  <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4, gridColumn: i === 0 ? 1 : 3, gridRow: 1, opacity: k === "first" && opensOnPrev ? 0.5 : 1 }}>
                    <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{label}{k === "last" ? "（可选）" : opensOnPrev ? "（衔接前一片段时不使用）" : ""}</span>
                    {r ? (
                      <Thumb res={r} size="pick" aspect="16/9" bare style={{ border: "1px solid var(--color-divider)" }}>
                        <span style={{ position: "absolute", left: 4, bottom: 4, fontSize: 10, padding: "1px 5px", background: "var(--color-bg)", color: "var(--color-text)", maxWidth: "80%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
                        <button onClick={() => void patchRun(k === "first" ? { firstRes: null } : { lastRes: null })} style={{ position: "absolute", right: 4, top: 4, width: 22, height: 22, padding: 0, border: 0, background: "var(--color-bg)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><Icon name="x" size={13} /></button>
                      </Thumb>
                    ) : (
                      <button onClick={() => { setSlot(k); toast(`从资源面板点选一张图片作为${label}`); }} style={{ aspectRatio: "16/9", border: `1px dashed ${focused ? "var(--color-accent)" : "var(--color-neutral-400)"}`, background: focused ? "var(--color-accent-100)" : "transparent", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, font: "inherit", fontSize: 12, color: "var(--color-neutral-700)", cursor: "pointer" }}>
                        <Icon name="image" /><span>从资源面板选择图片</span>
                      </button>
                    )}
                  </div>
                );
              })}
              <div style={{ gridColumn: 2, gridRow: 1, paddingTop: 18, color: "var(--color-neutral-500)" }}><Icon name="arrow" /></div>
            </div>
          )}

          {seg.mode === "ref" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(116px,1fr))", gap: "var(--space-2)" }}>
                {seg.refs.map((id, i) => {
                  const r = res(id);
                  if (!r) return null;
                  // An audio reference (a 音色, say) plays in its tile.
                  const audio = r.type === "audio" || r.type === "voice";
                  return (
                    <div key={id} style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                      <Thumb res={r} size="pick" aspect="4/3" bare style={{ border: "1px solid var(--color-divider)" }} content={audio ? <AudioChip res={r} bars={16} height={14} stacked /> : undefined}>
                        <span style={{ position: "absolute", left: 4, top: 4, fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 12, padding: "0 5px", background: "var(--color-accent)", color: "var(--color-bg)" }}>@{on.length + i + 1}</span>
                        <button onClick={() => void patchRun({ refs: seg.refs.filter((x) => x !== id) })} style={{ position: "absolute", right: 4, top: 4, width: 20, height: 20, padding: 0, border: 0, background: "var(--color-bg)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><Icon name="x" size={12} /></button>
                      </Thumb>
                      {audio && <span title={r.name} style={{ fontSize: 11, color: "var(--color-neutral-700)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>}
                      {r.type === "image" && pictureVoice(id)}
                    </div>
                  );
                })}
                {refTotal < MAX_REFS && (
                  <div style={{ aspectRatio: "4/3", border: "1px dashed var(--color-neutral-400)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, fontSize: 11, color: "var(--color-neutral-600)", textAlign: "center", padding: 4 }}>
                    <Icon name="plus" /><span>点选资源面板中的素材</span>
                  </div>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 12, color: "var(--color-neutral-700)" }}>
                <span>片段引用素材 · 图片可选音色，作为该人物的音频引用</span>
                <span style={{ flex: 1 }} />
                <span style={{ color: refTotal >= MAX_REFS ? WARN : undefined }}>引用 <b>{refTotal}</b>/{MAX_REFS}</span>
                <span style={{ color: rv.audioCount >= MAX_AUDIO_REFS ? WARN : undefined }}>音频 <b>{rv.audioCount}</b>/{MAX_AUDIO_REFS}</span>
              </div>
              {order.length > 0 && (
                <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", fontSize: 11, color: "var(--color-neutral-700)", marginTop: 6 }}>
                  <span style={{ marginRight: 2 }}>输入顺序 · 点击插入</span>
                  {order.map((p) => (
                    // mousedown would blur the prompt box (saving a stale draft); keep focus and the cursor, and let the box insert.
                    <button key={p.pic} className="hov-dim" onMouseDown={(e) => e.preventDefault()} onClick={() => insertRef(p.label)} title={`在提示词光标处插入 ${p.label}`}
                      style={{ display: "flex", alignItems: "center", gap: 4, padding: "2px 7px", border: 0, borderRadius: 5, font: "inherit", fontSize: 11, cursor: "pointer", background: p.subject ? "var(--color-accent)" : "var(--color-neutral-200)", color: p.subject ? "#fff" : "var(--color-text)" }}>
                      <b>{p.pic}</b>{p.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="field">
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 5 }}>
              <label style={{ margin: 0, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>{PROMPT_LABEL[seg.mode]}</label>
              {rewriteOn && (rw || busy) && (
                <Seg small value={rwTab} onChange={setTab} optStyle={{ padding: "2px 9px", gap: 5 }} options={(["orig", "rw"] as const).map((v) => ({
                  value: v,
                  label: <>{v === "orig" ? "原始" : "改写"}{(v === "rw") === useRw && <span title="生成使用此提示词" style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-accent)" }} />}</>,
                }))} />
              )}
              <span style={{ flex: 1 }} />
              {rwTab === "rw" && (<>
                {!busy && !!rw?.warnings.length && <RewriteNotes notes={rw.warnings} />}
                <button className="btn btn-ghost" onClick={() => void patch({ rewrite: null })} disabled={busy} style={{ fontSize: 12, padding: "2px 6px" }}>清除</button>
              </>)}
              {rewriteOn && (
                <button className="btn btn-secondary" onClick={() => setRwOpen(true)} style={{ fontSize: 12, padding: "4px 10px", minHeight: 28 }}>
                  <Icon name="sparkle" size={13} />AI 改写
                </button>
              )}
            </div>
            {rwTab === "orig" ? (
              <EditableText key={seg.id} multiline value={seg.prompt} onCommit={commitPrompt} delayMs={700} placeholder={PROMPT_PH[seg.mode]} className="input"
                insertRef={insertPrompt} style={{ minHeight: 110, width: "100%" }} />
            ) : (
              <div style={{ position: "relative" }}>
                <EditableText key={seg.id} multiline value={rw?.text ?? ""} onCommit={(t) => patch({ rewriteText: t })} placeholder="改写结果" className="input"
                  style={{ minHeight: 110, width: "100%", background: "var(--color-accent-100)" }} />
                {busy && <RewriteBusy model={rwModel} />}
              </div>
            )}
            {rewriteOn && (rw || busy) && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>生成使用</span>
                <Seg small value={useRw ? "rw" : "orig"} onChange={(use) => rw && void patchRun({ rewriteUse: use })} optStyle={{ padding: "2px 9px" }}
                  options={[{ value: "orig", label: "原始提示词" }, { value: "rw", label: "改写提示词", disabled: !rw }]} />
                {!busy && stale.length > 0 && (<>
                  <StaleNote changed={stale} />
                  <button className="btn btn-ghost" onClick={() => { setTab("rw"); void rewrite(); }} style={{ fontSize: 12, padding: "2px 8px", minHeight: 26 }}>
                    <Icon name="sparkle" size={13} />重新改写
                  </button>
                </>)}
              </div>
            )}
          </div>
          {seg.mode !== "ref" && !seg.swDismiss && hasQuote(seg.prompt) && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", margin: "-6px 0 0", padding: "6px 10px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12 }}>
              <Icon name="info" size={14} />
              <span style={{ flex: "1 1 220px", lineHeight: 1.5 }}>提示词里有台词。当前模式下由 H3 自动配音，声音不可控；需要固定音色，请切换到引用模式，在人物图片上选择音色。</span>
              <button className="btn btn-ghost" onClick={() => { setSlot(null); void run(api.patch(`/api/segments/${seg.id}`, { mode: "ref" }), "已切换到引用模式 · 在人物图片上选择音色"); }}
                style={{ fontSize: 12, padding: "2px 8px", minHeight: 24, color: "var(--color-accent-800)" }}><Icon name="ref" size={13} />切换到引用模式</button>
              <button className="btn btn-ghost btn-icon" onClick={() => void patchRun({ swDismiss: true })} title="本片段不再提示" style={{ width: 22, height: 22 }}><Icon name="x" size={12} /></button>
            </div>
          )}
          {seg.mode === "ref" && rv.audios.some((a) => a.kind !== "audio") && tildeInLine(seg.prompt) && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "-6px 0 0", padding: "6px 10px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12 }}>
              <Icon name="info" size={14} />
              <span style={{ flex: 1, lineHeight: 1.5 }}>台词里有「～」。用音色时 H3 可能把字音拖长、唱走样（实测「呀」会变成「压」，声音也更不像音色），建议改用「。。。」或普通标点。</span>
            </div>
          )}
          {lineHints({ prompt: seg.prompt, sent: useRw && rw?.text.trim() ? rw.text : seg.prompt, voiced: seg.mode === "ref" && rv.audios.some((a) => a.kind !== "audio"), durationSec: seg.durationSec, motion: connects(seg, index) }).map((h) => (
            <div key={h.slice(0, 8)} style={{ display: "flex", alignItems: "center", gap: 8, margin: "-6px 0 0", padding: "6px 10px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12 }}>
              <Icon name="info" size={14} />
              <span style={{ flex: 1, lineHeight: 1.5 }}>{h}</span>
            </div>
          ))}
          {vpick && <VoicePickDialog seg={seg} resId={vpick} onClose={() => setVpick(null)} />}
          {memAsk && <MemoryRiskDialog risk={memAsk.risk} onGo={() => { setMemAsk(null); void submit(memAsk.orig); }} onClose={() => setMemAsk(null)} />}
          {staleAsk && (
            <StaleRewriteDialog changed={stale} onRewrite={() => void staleChoice("rewrite")} onOrig={() => void staleChoice("orig")}
              onKeep={() => void staleChoice("keep")} onClose={() => setStaleAsk(false)} />
          )}
          {rwOpen && (
            <RewriteDialog seg={seg} promptLabel={PROMPT_LABEL[seg.mode]} promptPh={PROMPT_PH[seg.mode]} stale={stale}
              models={models} model={rwModel} setModel={setRwModel} busy={busy} onRun={rewrite} commitPrompt={commitPrompt} promptSaved={() => promptSave.current}
              patch={patch} onAdopted={() => { setRwOpen(false); setTab("rw"); }} onClose={() => setRwOpen(false)} />
          )}

          <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="field" style={{ flex: "none" }}><label>时长（{SEG_MIN_SEC}–{SEG_MAX_SEC} 秒）</label>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Seg<number> small value={custom ? -1 : seg.durationSec}
                  onChange={(v) => { if (v === -1) { setCustom(true); if (DURS.includes(seg.durationSec)) { setDurDraft("12"); void patchRun({ durationSec: 12 }); } } else { setCustom(false); void patchRun({ durationSec: v }); } }}
                  options={[...DURS.map((d) => ({ value: d, label: `${d}s`, title: `${d} 秒` })), { value: -1, label: <Icon name="slider" size={14} />, title: "自定义时长" }]} />
                {custom && (
                  <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    <input className="input" type="number" min={SEG_MIN_SEC} max={SEG_MAX_SEC} step={1} value={durDraft} onChange={(e) => setDurDraft(e.target.value)} onBlur={(e) => commitDur(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commitDur((e.target as HTMLInputElement).value)} style={{ width: 56, minHeight: 30, padding: "3px 6px", fontSize: 13, textAlign: "center" }} />
                    <span style={{ fontSize: 13, color: "var(--color-neutral-700)" }}>秒</span>
                  </div>
                )}
              </div>
            </div>
            <div className="field" style={{ flex: "1 1 160px", minWidth: 150, maxWidth: 220 }}><label>模型</label>
              <select className="input" value={seg.model} onChange={(e) => void patchRun({ model: e.target.value as VideoModel })} style={{ minHeight: 30, padding: "3px 8px", fontSize: 13 }}>
                {VIDEO_MODELS.map((m) => <option key={m} value={m}>{MODEL_LABEL[m]}</option>)}
              </select>
            </div>
            <label title="生成后对画面中的人脸做修复增强" style={{ display: "flex", alignItems: "center", gap: 6, alignSelf: "flex-end", minHeight: 30, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" }}>
              <input type="checkbox" checked={seg.faceFix} onChange={(e) => void patchRun({ faceFix: e.target.checked })} style={{ width: 16, height: 16, accentColor: "var(--color-accent)" }} />人脸修复
            </label>
            <label title="生成后用 NVIDIA RTX 去模糊让画面更清晰（每段多约 3 秒）；大片虚化的背景可能出现轻微色块" style={{ display: "flex", alignItems: "center", gap: 6, alignSelf: "flex-end", minHeight: 30, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" }}>
              <input type="checkbox" checked={seg.sharpen} onChange={(e) => void patchRun({ sharpen: e.target.checked })} style={{ width: 16, height: 16, accentColor: "var(--color-accent)" }} />清晰增强
            </label>
            <label title={index === 0 ? "第一个片段没有前序片段，无需衔接" : seg.mode === "frames" ? "引用前一片段的尾部帧与音频上下文；首尾帧模式下由它代替首帧，尾帧照常生效" : "引用前一片段的尾部帧与音频上下文"} style={{ display: "flex", alignItems: "center", gap: 6, alignSelf: "flex-end", minHeight: 30, fontSize: 13, cursor: index === 0 ? "default" : "pointer", whiteSpace: "nowrap", opacity: index === 0 ? 0.45 : 1 }}>
              <input type="checkbox" checked={index > 0 && seg.motion} disabled={index === 0} onChange={(e) => void patchRun({ motion: e.target.checked })} style={{ width: 16, height: 16, accentColor: "var(--color-accent)" }} />Motion 衔接前一片段
            </label>
          </div>

          {resIssue && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "6px 10px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12 }}>
              <Icon name="info" size={14} />
              <span style={{ flex: "1 1 220px", lineHeight: 1.5 }}>{resIssue}，当前视频分辨率 {video.res}。</span>
              <button className="btn btn-ghost" onClick={() => open({ kind: "output", videoId: video.id, suggestRes: SUGGESTED_RES_768 })}
                style={{ fontSize: 12, padding: "2px 8px", minHeight: 24, color: "var(--color-accent-800)" }}><Icon name="slider" size={13} />调整分辨率</button>
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", flexWrap: "wrap", paddingTop: "var(--space-2)" }}>
            <PrimaryButton onClick={generate} disabled={submitting || !!resIssue || cantGenerate(seg, rewriteOn, on.length, opensOnPrev)}><Icon name="sparkle" />{submitting ? "提交中…" : seg.status === "running" ? "加入队列" : seg.status === "done" ? "重新生成" : "生成片段"}</PrimaryButton>
            {featureOn(state.config, "wfHint") && <span style={{ fontSize: 12, color: "var(--color-neutral-600)", display: "flex", alignItems: "center", gap: 5 }}><Icon name="workflow" size={13} />ComfyUI 工作流 · {wfName}</span>}
            <button className="btn btn-ghost" onClick={remove} style={{ marginLeft: "auto", color: "var(--color-neutral-700)" }}><Icon name="trash" />删除片段</button>
          </div>
        </div>

        <SegmentPreview seg={seg} video={video} index={index} job={job} queued={queuedJobs.length} submitting={submitting} onCancel={() => void cancel()} onCancelQueued={() => void cancelQueued()} onRetry={() => void generate()} />
      </div>
    </>
  );
}
