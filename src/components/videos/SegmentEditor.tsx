"use client";
import { useEffect, useRef, useState } from "react";
import { SEG_MAX_SEC, SEG_MIN_SEC } from "@/lib/dims";
import { MODE_LABEL, MODE_WORKFLOW, MODEL_LABEL, type SegmentMode, type VideoModel } from "@/lib/labels";
import { rewriteChanges } from "@/lib/rewrite-inputs";
import { featureOn, segmentWorkflowName } from "@/lib/recipes";
import { connects } from "@/lib/video-settings";
import type { MemoryRisk } from "@/lib/comfy/memory";
import type { Segment, Video } from "@/lib/types";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";
import { api } from "../api";
import { useWb } from "../ctx";
import { EditableText } from "../ui/EditableText";
import { Icon } from "../ui/Icon";
import { PrimaryButton } from "../ui/PrimaryButton";
import { Seg } from "../ui/Seg";
import { AudioChip } from "../ui/AudioChip";
import { Thumb } from "../ui/Thumb";
import { picOrder, segIndex, segmentJobs, segStatus, segSubjects, takeHistory } from "../vm";
import { MemoryRiskDialog } from "./MemoryRiskDialog";
import { cantGenerate, continuesTake } from "./pick";
import { useAutoExtract, VoiceSrcSeg } from "./DialoguePanel";
import { RewriteBusy, RewriteDialog, RewriteNotes, StaleNote, StaleRewriteDialog, type RewriteEdit } from "./RewriteDialog";
import { SegmentPreview } from "./SegmentPreview";

const PROMPT_LABEL: Record<SegmentMode, string> = { text: "提示词", frames: "运动 / 镜头描述", ref: "提示词" };
const PROMPT_PH: Record<SegmentMode, string> = { text: "描述画面、主体、动作与镜头运动…", frames: "描述首帧到尾帧之间的运动与镜头变化…", ref: "用 @1 @2 指代引用素材，例如：@1 在 @2 的场景中奔跑" };
const DURS = [5, 8, 10, 15];

type Props = { video: Video; seg: Segment; index: number; slot: "first" | "last" | null; setSlot: (s: "first" | "last" | null) => void; onDeleted: () => void };

export function SegmentEditor({ video, seg, index, slot, setSlot, onDeleted }: Props) {
  const { state, run, toast, open } = useWb();
  const models = state.config.models.map((m) => m.name);
  const [rwModel, setRwModel] = useState(state.config.rwModel || models[0] || "");
  const [busy, setBusy] = useState(false);
  const [rwOpen, setRwOpen] = useState(false);
  const [autoDlg, setAutoDlg] = useAutoExtract();
  const [tab, setTab] = useState<"orig" | "rw">("orig");
  const [submitting, setSubmitting] = useState(false);
  const [staleAsk, setStaleAsk] = useState(false);
  const [memAsk, setMemAsk] = useState<{ risk: MemoryRisk; orig: boolean } | null>(null);
  const [custom, setCustom] = useState(!DURS.includes(seg.durationSec));
  const [durDraft, setDurDraft] = useState(String(seg.durationSec));
  useEffect(() => { setCustom(!DURS.includes(seg.durationSec)); setDurDraft(String(seg.durationSec)); }, [seg.id, seg.durationSec]);
  const st = segStatus(seg);
  const hist = takeHistory(state.takes.filter((t) => t.segmentId === seg.id), seg);
  // 全局主体 (design v27): every 引用 segment uses all of them as @1…@N, before its own references, sharing the 6 slots.
  const on = segSubjects(seg, state.subjects);
  const refTotal = on.length + seg.refs.length;
  const insertPrompt = useRef<((text: string) => void) | null>(null);
  const openSubjects = () => open({ kind: "subj", videoId: seg.videoId });
  // Each 生成 queues one more generation (as in ComfyUI): the one executing, then those waiting behind it.
  const [job, ...queuedJobs] = segmentJobs(state.jobs, seg.id);
  const res = (id: string | null) => (id ? state.resources.find((r) => r.id === id) : undefined);
  const order = picOrder(seg, state.subjects);
  const prevSeg = state.segments.filter((s) => s.videoId === seg.videoId).sort((a, b) => a.position - b.position)[index - 1];
  // 首尾帧 + Motion: the previous take's tail opens the clip in place of the first frame (submit skips it).
  const opensOnPrev = continuesTake(seg, index, prevSeg);
  const patch = (p: Partial<Segment> & RewriteEdit) => api.patch(`/api/segments/${seg.id}`, p).then(() => run(Promise.resolve()));
  // 改写 / 复制改写指令 read the saved prompt, and their click blurs the prompt box first: wait for that save.
  const promptSave = useRef<Promise<unknown>>(Promise.resolve());
  const commitPrompt = (prompt: string) => {
    const p = patch({ prompt });
    promptSave.current = p.catch(() => undefined);
    return p;
  };
  const patchRun = (p: Partial<Segment> & RewriteEdit) => run(api.patch(`/api/segments/${seg.id}`, p));
  const rewriteOn = featureOn(state.config, "rewrite");
  const rw = rewriteOn ? seg.rewrite : null;
  const useRw = rw?.use === "rw";
  // 改写稿已过期: the materials changed since the rewrite, which still describes the old ones.
  const stale = rw ? rewriteChanges(seg, on.map((s) => s.resId), connects(seg, index)) : [];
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
    const out = await run(api.post(`/api/segments/${seg.id}/rewrite`, { model: rwModel, extractDialogue: autoDlg }), "改写完成");
    setBusy(false);
    return !!out;
  };
  const remove = async () => {
    if (!confirm(`删除片段「${seg.name}」？${seg.status === "running" ? "正在进行的生成会被终止。" : ""}`)) return;
    if (await run(api.del(`/api/segments/${seg.id}`), "已删除片段")) onDeleted();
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
              <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ color: "var(--color-accent-700)" }}><Icon name="user" size={14} /></span><span style={{ fontSize: 13, fontWeight: 700 }}>全局主体</span>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)", flex: "1 1 200px" }}>所有引用片段自动使用 · 按主体顺序固定为 @1…@N，片段素材接在其后；仅在「管理」中增删</span>
                  <button className="btn btn-ghost" onClick={openSubjects} style={{ fontSize: 12, padding: "2px 8px", minHeight: 26 }}>管理</button>
                </div>
                {on.length > 0 ? (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {on.map((j, k) => {
                      const r = res(j.resId);
                      const desc = j.description.trim() || r?.description.trim() || "";
                      return (
                        <button key={j.id} onClick={openSubjects} title={`${r?.name ?? "资源已删除"}\n${desc || "无描述：AI 改写前会先识图生成描述（存入资源并复制到本视频）"}`} className="hov-dim"
                          style={{ position: "relative", width: 64, aspectRatio: "1", padding: 0, borderRadius: 7, cursor: "pointer", border: 0, overflow: "hidden", background: "var(--color-neutral-200)", outline: "2px solid var(--color-accent)", outlineOffset: 1 }}>
                          {r && <Thumb res={r} size="pick" bare />}
                          <span style={{ position: "absolute", left: 3, top: 3, fontWeight: 700, fontSize: 10, padding: "1px 5px", borderRadius: 4, background: "var(--color-accent)", color: "#fff" }}>@{k + 1}</span>
                          {!desc && <span style={{ position: "absolute", left: 3, right: 3, bottom: 3, fontSize: 9, padding: "1px 0", borderRadius: 3, background: "rgba(0,0,0,.55)", color: "#fff", textAlign: "center" }}>无描述 · 仅图</span>}
                        </button>
                      );
                    })}
                  </div>
                ) : <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>本视频还没有全局主体，点「管理」从资源中添加角色或道具</span>}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(96px,1fr))", gap: "var(--space-2)" }}>
                {seg.refs.map((id, i) => {
                  const r = res(id);
                  if (!r) return null;
                  // 预览 TTS 语音: an audio reference (a 对白 dubbing, say) plays in its tile.
                  const audio = r.type === "audio" || r.type === "voice";
                  return (
                    <div key={id} style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                      <Thumb res={r} size="pick" aspect="4/3" bare style={{ border: "1px solid var(--color-divider)" }} content={audio ? <AudioChip res={r} bars={16} height={14} stacked /> : undefined}>
                        <span style={{ position: "absolute", left: 4, top: 4, fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 12, padding: "0 5px", background: "var(--color-accent)", color: "var(--color-bg)" }}>@{on.length + i + 1}</span>
                        <button onClick={() => void patchRun({ refs: seg.refs.filter((x) => x !== id) })} style={{ position: "absolute", right: 4, top: 4, width: 20, height: 20, padding: 0, border: 0, background: "var(--color-bg)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><Icon name="x" size={12} /></button>
                      </Thumb>
                      {audio && <span title={r.name} style={{ fontSize: 11, color: "var(--color-neutral-700)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>}
                    </div>
                  );
                })}
                {refTotal < MAX_REFS && (
                  <div style={{ aspectRatio: "4/3", border: "1px dashed var(--color-neutral-400)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, fontSize: 11, color: "var(--color-neutral-600)", textAlign: "center", padding: 4 }}>
                    <Icon name="plus" /><span>点选资源面板中的素材</span>
                  </div>
                )}
              </div>
              <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>片段引用素材 · 图片 / 视频 / 音频 · 含主体共 {refTotal}/{MAX_REFS}</span>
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
          {seg.dlg.length > 0 && <DialogueStrip seg={seg} video={video} onEdit={rewriteOn ? () => setRwOpen(true) : undefined} />}
          {memAsk && <MemoryRiskDialog risk={memAsk.risk} onGo={() => { setMemAsk(null); void submit(memAsk.orig); }} onClose={() => setMemAsk(null)} />}
          {staleAsk && (
            <StaleRewriteDialog changed={stale} onRewrite={() => void staleChoice("rewrite")} onOrig={() => void staleChoice("orig")}
              onKeep={() => void staleChoice("keep")} onClose={() => setStaleAsk(false)} />
          )}
          {rwOpen && (
            <RewriteDialog seg={seg} video={video} autoDlg={autoDlg} setAutoDlg={setAutoDlg} promptLabel={PROMPT_LABEL[seg.mode]} promptPh={PROMPT_PH[seg.mode]} subjN={seg.mode === "ref" ? on.length : 0} stale={stale}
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
                {(["standard", "turbo", "fast"] as const).map((m) => <option key={m} value={m}>{MODEL_LABEL[m]}</option>)}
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

          <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", flexWrap: "wrap", paddingTop: "var(--space-2)" }}>
            <PrimaryButton onClick={generate} disabled={submitting || cantGenerate(seg, rewriteOn, on.length, opensOnPrev)}><Icon name="sparkle" />{submitting ? "提交中…" : seg.status === "running" ? "加入队列" : seg.status === "done" ? "重新生成" : "生成片段"}</PrimaryButton>
            {featureOn(state.config, "wfHint") && <span style={{ fontSize: 12, color: "var(--color-neutral-600)", display: "flex", alignItems: "center", gap: 5 }}><Icon name="workflow" size={13} />ComfyUI 工作流 · {wfName}</span>}
            <button className="btn btn-ghost" onClick={remove} style={{ marginLeft: "auto", color: "var(--color-neutral-700)" }}><Icon name="trash" />删除片段</button>
          </div>
        </div>

        <SegmentPreview seg={seg} video={video} index={index} job={job} queued={queuedJobs.length} submitting={submitting} onCancel={() => void cancel()} onCancelQueued={() => void cancelQueued()} onRetry={() => void generate()} />
      </div>
    </>
  );
}

/** 对白 under the prompt (design 2026-10-24): how many lines, each role's 音色, the synthesized audio; 编辑对白 opens AI 改写. */
function DialogueStrip({ seg, video, onEdit }: { seg: Segment; video: Video; onEdit?: () => void }) {
  const { state } = useWb();
  const roles = [...new Set(seg.dlg.map((l) => l.who.trim()).filter(Boolean))];
  const native = seg.voiceSrc === "native";
  const dub = seg.dlgRes && !native ? state.resources.find((r) => r.id === seg.dlgRes) : undefined;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", margin: "-6px 0 var(--space-3)", padding: "6px 10px", borderRadius: 7, background: "var(--color-neutral-100)", fontSize: 12 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: 600, color: "var(--color-neutral-800)" }}><Icon name="mic" size={14} />对白 {seg.dlg.length} 句</span>
      <VoiceSrcSeg seg={seg} />
      {roles.map((r) => {
        const v = state.resources.find((x) => x.id === video.voiceBind[r] && x.type === "voice");
        return (
          <span key={r} style={{ display: "flex", alignItems: "center", gap: 4, padding: "1px 7px", borderRadius: 5, background: "var(--color-surface)", color: v || native ? "var(--color-neutral-800)" : "var(--color-danger,#b4443c)" }}>
            <b>{r}</b>{native ? "" : v ? ` · ${v.name.split(" · ")[1] ?? v.name}` : " · 未绑定音色"}
          </span>
        );
      })}
      <span style={{ flex: 1 }} />
      {dub && dub.status !== "failed" && <div style={{ flex: "1 1 220px", maxWidth: 320 }}><AudioChip res={dub} bars={32} /></div>}
      {onEdit && <button className="btn btn-ghost" onClick={onEdit} style={{ fontSize: 12, padding: "2px 8px", minHeight: 24 }}>编辑对白</button>}
    </div>
  );
}
