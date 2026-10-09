"use client";
import { useState } from "react";
import { clock, dimsLabel, parseDims } from "@/lib/dims";
import { fileUrl } from "@/lib/urls";
import { DEF_SV, scaleDims, SeedVR2Schema, type SeedVR2Cfg } from "@/lib/video-settings";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { segIndex, takeHistory } from "../vm";
import { SeedVR2Fields } from "./SeedVR2Fields";

const KEY = "h3studio-post-sv";
/** 后处理 parameters stay in this browser (localStorage), like the image dialog's. */
function loadSv(): SeedVR2Cfg {
  try {
    const parsed = SeedVR2Schema.safeParse({ ...DEF_SV, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") });
    return parsed.success ? parsed.data : DEF_SV;
  } catch {
    return DEF_SV;
  }
}
const saveSv = (sv: SeedVR2Cfg) => {
  try { localStorage.setItem(KEY, JSON.stringify(sv)); } catch { /* storage unavailable */ }
};
const upLabel = (dims: string | null, k: number) => {
  const d = parseDims(dims);
  return d ? dimsLabel(scaleDims(d, k)) : "—";
};

/** 后处理 · SeedVR2 精修放大 (design v24): upscale finished segments; each result becomes a new take used for export. */
export function PostDialog({ videoId }: { videoId: string }) {
  const { state, close, run } = useWb();
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [focusId, setFocusId] = useState<string | null>(null);
  const [sv, setSvState] = useState<SeedVR2Cfg>(loadSv);
  const [submitting, setSubmitting] = useState(false);
  const setSv = (next: SeedVR2Cfg) => { setSvState(next); saveSv(next); };
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const upscaling = new Set(state.jobs.filter((j) => j.kind === "post").map((j) => j.targetId));
  const rows = state.segments
    .filter((s) => s.videoId === videoId)
    .sort((a, b) => a.position - b.position)
    .map((seg, i) => {
      const h = takeHistory(state.takes.filter((t) => t.segmentId === seg.id), seg);
      const row = h.rows.find((r) => r.picked);
      return { seg, idx: segIndex(i), take: row?.take, ver: h.pickLabel, busy: upscaling.has(seg.id) };
    })
    .filter((r): r is typeof r & { take: NonNullable<typeof r.take> } => r.seg.status === "done" && !!r.take);
  const chosen = rows.filter((r) => sel[r.seg.id] && !r.busy);
  const pickable = rows.filter((r) => !r.busy);
  const all = pickable.length > 0 && chosen.length === pickable.length;
  const focus = rows.find((r) => r.seg.id === focusId) ?? rows[0];
  const toggle = (id: string) => setSel((s) => ({ ...s, [id]: !s[id] }));
  const submit = async () => {
    if (!chosen.length || submitting) return;
    setSubmitting(true);
    const ok = await run(api.post(`/api/videos/${videoId}/post`, { segmentIds: chosen.map((r) => r.seg.id), sv }), `已提交 SeedVR2 ×${sv.scale} · ${chosen.length} 个片段，完成后作为新版本并设为拼接使用`);
    setSubmitting(false);
    if (ok) close();
  };
  const check: React.CSSProperties = { width: 15, height: 15, accentColor: "var(--color-accent)" };
  const stage: React.CSSProperties = { background: "var(--color-accent-800)", color: "var(--color-accent-200)", display: "flex", alignItems: "center", justifyContent: "center" };
  return (
    <Dialog width={1080} onClose={close} corners={false} style={{ height: "min(720px,92vh)", padding: 0, gap: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "14px 18px", borderBottom: "1px solid var(--color-divider)" }}>
        <span className="dialog-title" style={{ flex: 1 }}>后处理 · SeedVR2 精修放大</span>
        <button className="btn btn-ghost btn-icon" onClick={close} aria-label="关闭"><Icon name="x" /></button>
      </div>
      {!rows.length && <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 40, fontSize: 13, color: "var(--color-neutral-700)" }}>还没有已完成的片段，生成后再来放大。</div>}
      {focus && (
        <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "minmax(0,340px) minmax(0,1fr)" }}>
          <div style={{ display: "flex", flexDirection: "column", minHeight: 0, borderRight: "1px solid var(--color-divider)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderBottom: "1px solid var(--color-divider)", fontSize: 12, color: "var(--color-neutral-700)" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <input type="checkbox" checked={all} disabled={!pickable.length} onChange={() => setSel(all ? {} : Object.fromEntries(pickable.map((r) => [r.seg.id, true])))} style={check} />全选
              </label>
              <span style={{ flex: 1 }} /><span>已选 {chosen.length} / {pickable.length}</span>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              {rows.map((r) => {
                const on = !!sel[r.seg.id] && !r.busy;
                return (
                  <div key={r.seg.id} onClick={() => setFocusId(r.seg.id)} style={{ display: "flex", alignItems: "center", gap: 10, padding: 6, borderRadius: 8, cursor: "pointer", border: `1px solid ${focus.seg.id === r.seg.id ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
                    <input type="checkbox" checked={on} disabled={r.busy} onChange={() => toggle(r.seg.id)} onClick={(e) => e.stopPropagation()} style={{ ...check, flex: "none", marginLeft: 4 }} />
                    <div style={{ ...stage, position: "relative", flex: "none", width: 96, aspectRatio: "16/9", borderRadius: 5, overflow: "hidden" }}>
                      {r.take.thumb && <img src={fileUrl(r.take.thumb)!} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />}
                      <span style={{ position: "relative", display: "flex" }}><Icon name="play" size={14} /></span>
                      <span style={{ position: "absolute", right: 4, bottom: 2, fontSize: 10, textShadow: "0 1px 2px rgba(0,0,0,.6)" }}>{r.take.durationSec}s</span>
                    </div>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.idx} {r.seg.name}</span>
                      <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{r.ver} · {r.take.genDims}</span>
                      {r.busy ? <span style={{ fontSize: 10, color: "var(--color-accent-800)" }}>后处理中…</span>
                        : r.take.post && <span style={{ fontSize: 10, color: "var(--color-accent-800)" }}>已是 {r.take.post} 版本</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", minHeight: 0, overflow: "auto", padding: "14px 18px", gap: "var(--space-3)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 14, flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{focus.idx} {focus.seg.name} · {focus.ver}</span>
              {focus.take.post && <span className="tag tag-outline" style={{ fontSize: 10, padding: "0 6px" }}>{focus.take.post}</span>}
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: focus.busy ? "default" : "pointer", whiteSpace: "nowrap" }}>
                <input type="checkbox" checked={!!sel[focus.seg.id] && !focus.busy} disabled={focus.busy} onChange={() => toggle(focus.seg.id)} style={check} />
                {focus.busy ? "后处理中" : sel[focus.seg.id] ? "已选择" : "选择此片段"}
              </label>
            </div>
            <div style={{ ...stage, flex: "none", aspectRatio: "16/9", maxHeight: 300, background: "#000" }}>
              <video key={focus.take.id} src={fileUrl(focus.take.file)!} poster={focus.take.thumb ? fileUrl(focus.take.thumb)! : undefined} controls preload="metadata" playsInline style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            </div>
            <span title={focus.take.prompt} style={{ fontSize: 12, color: "var(--color-neutral-700)", lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{focus.take.prompt}</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px", borderRadius: 8, border: "1px solid var(--color-divider)" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>SeedVR2 · 精修放大</span>
                <span style={{ fontSize: 11, color: "var(--color-neutral-600)", lineHeight: 1.45 }}>对片段当前拼接版本做超分精修，结果作为该片段的新历史版本并自动设为拼接使用，原版本保留。</span>
              </div>
              <SeedVR2Fields sv={sv} set={(x) => setSv({ ...sv, ...x })} reset={() => setSv(DEF_SV)} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", padding: "12px 14px", borderRadius: 8, background: "var(--color-neutral-100)" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>当前尺寸</span><span style={{ fontSize: 18, fontWeight: 700 }}>{focus.take.genDims}</span></div>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>放大后</span><span style={{ fontSize: 18, fontWeight: 700, color: "var(--color-accent-800)" }}>{upLabel(focus.take.genDims, sv.scale)}</span></div>
              <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{clock(focus.take.durationSec)}</span>
            </div>
          </div>
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--space-2)", padding: "12px 18px", borderTop: "1px solid var(--color-divider)" }}>
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={() => void submit()} disabled={!chosen.length || submitting}>
          {submitting ? "提交中…" : chosen.length ? `放大 ${chosen.length} 个片段` : "请选择片段"}
        </button>
      </div>
    </Dialog>
  );
}
