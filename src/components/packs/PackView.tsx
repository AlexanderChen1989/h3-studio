"use client";
import { useEffect, useState } from "react";
import { SOURCE_LABEL } from "@/lib/labels";
import { api } from "../api";
import { AudioChip } from "../ui/AudioChip";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { EditableText } from "../ui/EditableText";
import { Icon, Spinner } from "../ui/Icon";
import { PrimaryButton } from "../ui/PrimaryButton";
import { Seg } from "../ui/Seg";
import { Thumb } from "../ui/Thumb";
import { batchDeleteNote, voiceUseLine, voiceUses } from "../vm";

type TypeF = "all" | "image" | "video" | "audio" | "voice";
type SrcF = "all" | "upload" | "comfy" | "design" | "record" | "camera";
const TYPE_OPTS: [TypeF, string][] = [["all", "全部"], ["image", "图片"], ["video", "视频"], ["audio", "音频"], ["voice", "音色"]];
/** 按来源过滤 (design 2026-10-24): what made the resource. */
const SRC_OPTS: [SrcF, string][] = [["all", "全部来源"], ["upload", "上传"], ["design", "AI 设计音色"], ["comfy", "AI 生成图片"], ["record", "手机录制"], ["camera", "手机拍摄"]];

export function PackView({ id, type }: { id: string; type?: "voice" }) {
  const { state, go, open, run } = useWb();
  const [typeF, setTypeF] = useState<TypeF>(type ?? "all");
  const [srcF, setSrcF] = useState<SrcF>("all");
  // 批量删除 (design v20): selection mode on the visible (filtered) resources.
  const [selMode, setSelMode] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [askDel, setAskDel] = useState(false);
  useEffect(() => { setSelMode(false); setSel([]); setAskDel(false); }, [id]);
  const pack = state.packs.find((p) => p.id === id);
  if (!pack) return <div style={{ padding: 32, color: "var(--color-neutral-600)" }}>资源包不存在。<button className="btn btn-ghost" onClick={() => go({ v: "packs" })}>返回资源包</button></div>;
  const res = state.resources.filter((r) => r.packId === id);
  const shown = res.filter((r) => (typeF === "all" || r.type === typeF) && (srcF === "all" || r.source === srcF));
  const videos = state.videos.filter((v) => v.packIds.includes(id));
  const patch = (body: Record<string, string>) => api.patch(`/api/packs/${id}`, body).then(() => run(Promise.resolve()));
  const remove = async () => {
    if (!confirm(`删除资源包「${pack.name}」及其全部 ${res.length} 个资源？`)) return;
    if (await run(api.del(`/api/packs/${id}`), "已删除资源包")) go({ v: "packs" });
  };
  const jobOf = (rid: string) => state.jobs.find((j) => j.targetId === rid);
  const count = (t: TypeF) => (t === "all" ? res.length : res.filter((r) => r.type === t).length);
  const visIds = shown.map((r) => r.id);
  const chosen = sel.filter((x) => visIds.includes(x));
  const allSel = visIds.length > 0 && chosen.length === visIds.length;
  const exitSel = () => { setSelMode(false); setSel([]); setAskDel(false); };
  const toggle = (rid: string) => setSel((a) => (a.includes(rid) ? a.filter((x) => x !== rid) : [...a, rid]));
  const deleteChosen = async () => {
    const n = chosen.length;
    setAskDel(false);
    if (await run(api.post("/api/resources/delete", { ids: chosen }), `已删除 ${n} 个资源`)) exitSel();
  };
  return (
    <div style={{ flex: 1, overflow: "auto", padding: "var(--space-6) var(--space-8) var(--space-8)" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        <button className="btn btn-ghost" onClick={() => go({ v: "packs" })} style={{ marginBottom: "var(--space-3)" }}><Icon name="back" />资源包</button>
        <div style={{ display: "flex", alignItems: "flex-end", gap: "var(--space-4)", flexWrap: "wrap", marginBottom: "var(--space-3)" }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: -10 }}>
              <EditableText value={pack.name} onCommit={(v) => patch({ name: v })} emptyFallback="未命名资源包" placeholder="资源包名称" title="点击修改名称" autoFocus={pack.name === "未命名资源包"} className="hov-border focus-edit"
                style={{ flex: 1, minWidth: 0, maxWidth: 520, font: "inherit", fontFamily: "var(--font-heading)", fontWeight: 700, fontSize: 32, lineHeight: 1.15, color: "var(--color-text)", background: "transparent", border: "1px solid transparent", borderRadius: 7, padding: "2px 10px" }} />
              <span style={{ color: "var(--color-neutral-500)" }}><Icon name="edit" size={13} /></span>
            </div>
            <EditableText value={pack.description} onCommit={(v) => patch({ description: v })} placeholder="添加描述…" className="hov-border focus-edit"
              style={{ width: "100%", maxWidth: 520, margin: "2px 0 0 -10px", font: "inherit", fontSize: 14, color: "var(--color-neutral-700)", background: "transparent", border: "1px solid transparent", borderRadius: 6, padding: "3px 10px" }} />
          </div>
          <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
            <button className="btn btn-ghost btn-icon" onClick={remove} title="删除资源包" style={{ width: 36, height: 36, color: "var(--color-neutral-700)" }}><Icon name="trash" /></button>
            <button className="btn btn-secondary" onClick={() => open({ kind: "upload", packId: id })}><Icon name="upload" />上传</button>
            <button className="btn btn-secondary" onClick={() => open({ kind: "voiceUpload", packId: id })}><Icon name="mic" />上传音色</button>
            <button className="btn btn-secondary" onClick={() => open({ kind: "voiceDesign", packId: id })}><Icon name="sparkle" />AI 设计音色</button>
            <PrimaryButton onClick={() => open({ kind: "imageGen", packId: id })}><Icon name="workflow" />AI 生成图片</PrimaryButton>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13, color: "var(--color-neutral-700)", marginBottom: "var(--space-6)" }}>
          <Icon name="link" /><span>关联视频</span>
          {videos.map((v) => (
            <button key={v.id} className="tag tag-accent" onClick={() => go({ v: "video", id: v.id })} style={{ border: 0, cursor: "pointer", fontFamily: "inherit" }}>{v.name}</button>
          ))}
          {!videos.length && <span>暂无</span>}
        </div>
        <div style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap", alignItems: "center", paddingBottom: "var(--space-3)", marginBottom: "var(--space-4)", borderBottom: "1px solid var(--color-divider)" }}>
          <Seg<TypeF> value={typeF} onChange={setTypeF} options={TYPE_OPTS.map(([t, label]) => ({ value: t, label, count: count(t) }))} />
          <select className="input" value={srcF} onChange={(e) => setSrcF(e.target.value as SrcF)} title="按来源过滤" style={{ width: "auto", minHeight: 34, padding: "4px 28px 4px 10px", fontSize: 13 }}>
            {SRC_OPTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, flex: "none" }}>
            {!selMode ? (
              <>
                <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>点击缩略图预览</span>
                <button className="btn btn-secondary" onClick={() => { setSelMode(true); setSel([]); }} style={{ fontSize: 13 }}><Icon name="check" size={11} />选择</button>
              </>
            ) : (
              <>
                <span style={{ fontSize: 13, color: "var(--color-neutral-700)", whiteSpace: "nowrap" }}>已选 <b>{chosen.length}</b> 个</span>
                <button className="btn btn-ghost" onClick={() => setSel(allSel ? [] : visIds)} style={{ fontSize: 13 }}>{allSel ? "取消全选" : "全选"}</button>
                <button className="btn btn-secondary" onClick={() => chosen.length && setAskDel(true)} disabled={!chosen.length} style={{ fontSize: 13, color: "var(--color-danger,#b4443c)" }}><Icon name="trash" />删除</button>
                <button className="btn btn-ghost" onClick={exitSel} style={{ fontSize: 13 }}>完成</button>
              </>
            )}
          </div>
        </div>
        {res.length === 0 && (
          <div style={{ padding: "48px 16px", border: "1.5px dashed var(--color-neutral-400)", borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, color: "var(--color-neutral-600)", fontSize: 13 }}>
            <Icon name="pkg" size={24} />这个资源包还没有资源，上传素材或用 AI 生成
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(132px,1fr))", gap: "var(--space-4)" }}>
          {shown.map((r) => {
            const job = jobOf(r.id);
            const on = selMode && sel.includes(r.id);
            return (
              // A div: a 音色 / 音频 tile holds its own play button.
              <div key={r.id} role="button" tabIndex={0} className="hov-accent" onClick={() => (selMode ? toggle(r.id) : open({ kind: "preview", resId: r.id }))} aria-pressed={selMode ? on : undefined}
                onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.currentTarget.click(); } }}
                style={{ display: "flex", flexDirection: "column", gap: 6, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", minWidth: 0 }}>
                <Thumb res={r} size="grid" progress={job?.progress} content={(r.type === "voice" || r.type === "audio") && r.status === "ready" ? <AudioChip res={r} bars={20} height={16} stacked /> : undefined} onCancel={job ? () => run(api.post("/api/queue/cancel", { jobId: job.id }), "已向 ComfyUI 发送终止请求") : undefined}
                  style={selMode ? { outline: on ? "2px solid var(--color-accent)" : "none", outlineOffset: 2 } : undefined}>
                  {selMode && (
                    <span style={{ position: "absolute", right: 5, top: 5, width: 20, height: 20, borderRadius: 4, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-neutral-500)"}`, background: on ? "var(--color-accent)" : "var(--color-bg)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2 }}>
                      {on && <Icon name="check" size={12} />}
                    </span>
                  )}
                </Thumb>
                <div style={{ minWidth: 0, width: "100%" }}>
                  <div style={{ fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
                  <div style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{SOURCE_LABEL[r.source]}{r.type === "voice" ? (r.meta.lang ? ` · ${r.meta.lang}` : "") : r.meta.workflow ? ` · ${r.meta.workflow}` : r.meta.size ? ` · ${r.meta.size}` : ""}</div>
                </div>
                {r.type === "image" && r.status === "ready" && <CardDescription id={r.id} text={r.description} />}
                {r.type === "voice" && (
                  <>
                    {/* 音色描述 (design 2026-10-25): written into H3 prompts; edited in the preview. */}
                    {r.description.trim()
                      ? <div title="音色描述 · 会写进 H3 提示词" style={{ width: "100%", fontSize: 11, lineHeight: 1.45, color: "var(--color-neutral-700)", padding: "4px 6px", borderRadius: 5, background: "var(--color-neutral-100)" }}>
                          <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", wordBreak: "break-word" }}>{r.description}</span>
                        </div>
                      : <span style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 4, fontSize: 11, padding: "3px 8px", borderRadius: 5, border: "1px dashed var(--color-danger,#b4443c)", color: "var(--color-danger,#b4443c)" }}><Icon name="warn" size={12} />缺音色描述 · 点击补写</span>}
                    <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>{voiceUseLine(voiceUses(r.id, state.videos, state.segments, state.resources))}</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
        {askDel && (
          <Dialog width={420} onClose={() => setAskDel(false)}>
            <span className="dialog-title">删除 {chosen.length} 个资源？</span>
            <div style={{ fontSize: 14, lineHeight: 1.55, color: "var(--color-neutral-700)" }}>{batchDeleteNote(chosen, state.segments, state.subjects)} 此操作无法撤销。</div>
            <div className="dialog-actions">
              <button className="btn btn-ghost" onClick={() => setAskDel(false)}>取消</button>
              <button className="btn btn-primary" onClick={() => void deleteChosen()}>删除</button>
            </div>
          </Dialog>
        )}
      </div>
    </div>
  );
}

/** 图片描述 on a resource card (design v16): the text, or one click to have AI write it; edit it in the preview. */
function CardDescription({ id, text }: { id: string; text: string }) {
  const { describing, describeRes } = useWb();
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  if (describing[id]) return <span onClick={stop} style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 5, fontSize: 11, padding: "3px 8px", color: "var(--color-accent-700)", cursor: "default" }}><Spinner size={12} />识图中…</span>;
  if (text) return <div onClick={stop} title="图片描述（点击缩略图可编辑）" style={{ width: "100%", maxHeight: 50, overflowY: "auto", fontSize: 11, lineHeight: 1.45, color: "var(--color-neutral-700)", padding: "4px 6px", borderRadius: 5, background: "var(--color-neutral-100)", cursor: "default", wordBreak: "break-word" }}>{text}</div>;
  return (
    <span role="button" className="hov-tint" onClick={(e) => { stop(e); void describeRes(id, ""); }} title="基于图片自动生成描述"
      style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 4, fontSize: 11, padding: "3px 8px", borderRadius: 5, border: "1px dashed var(--color-accent)", color: "var(--color-accent-700)", cursor: "pointer" }}>
      <Icon name="sparkle" size={13} />AI 自动加描述
    </span>
  );
}
