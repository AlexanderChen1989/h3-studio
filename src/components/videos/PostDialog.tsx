"use client";
import { useState } from "react";
import { clock, dimsLabel, parseDims } from "@/lib/dims";
import { fileUrl } from "@/lib/urls";
import { DEF_RTX, DEF_SV, defaultPostScale, fit1080Scale, postSizeLevel, RtxPostSchema, scaleDims, SeedVR2Schema, type RtxPostCfg, type SeedVR2Cfg } from "@/lib/video-settings";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Seg } from "../ui/Seg";
import { segIndex, takeHistory } from "../vm";
import { SeedVR2Fields } from "./SeedVR2Fields";

/** The tab: 插帧 alone, or an upscale (RTX 快速放大 / SeedVR2 精修放大) that may add 插帧 after it. */
type Method = "interp" | "rtx" | "seedvr2";
/** 后处理 parameters stay in this browser (localStorage), like the image dialog's. */
function load<T>(key: string, schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }, def: T): T {
  try {
    const parsed = schema.safeParse(typeof def === "object" ? { ...def, ...JSON.parse(localStorage.getItem(key) ?? "{}") } : JSON.parse(localStorage.getItem(key) ?? "null"));
    return parsed.success ? (parsed.data as T) : def;
  } catch {
    return def;
  }
}
const save = (key: string, v: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ }
};
const METHOD_SCHEMA = {
  safeParse: (v: unknown) => (v === "interp" || v === "rtx" || v === "seedvr2" ? { success: true, data: v as Method } : v === "none" ? { success: true, data: "interp" as Method } : { success: false }),
};
const BOOL_SCHEMA = { safeParse: (v: unknown) => (typeof v === "boolean" ? { success: true, data: v } : { success: false }) };
const RTX_SCALES = [1.5, 2];
const upLabel = (dims: string | null, k: number) => {
  const d = parseDims(dims);
  return d ? dimsLabel(scaleDims(d, k)) : "—";
};

/** 后处理 (design v24): SeedVR2 精修放大, or the fast RTX upscale; each result becomes a new take used for export. */
export function PostDialog({ videoId }: { videoId: string }) {
  const { state, close, run } = useWb();
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [focusId, setFocusId] = useState<string | null>(null);
  const [sv, setSvState] = useState<SeedVR2Cfg>(() => load("h3studio-post-sv", SeedVR2Schema, DEF_SV));
  // SeedVR2's multiplier starts at the smaller of ×2 and 1080p for the shown take each time the dialog opens, until it is changed.
  const [svScaleSet, setSvScaleSet] = useState(false);
  const [rtx, setRtxState] = useState<RtxPostCfg>(() => load("h3studio-post-rtx", RtxPostSchema, DEF_RTX));
  const [method, setMethodState] = useState<Method>(() => load("h3studio-post-method", METHOD_SCHEMA, "interp"));
  // 插帧 after an upscale (the 插帧 tab always interpolates).
  const [interpAfter, setInterpState] = useState<boolean>(() => load("h3studio-post-interp", BOOL_SCHEMA, false));
  const [submitting, setSubmitting] = useState(false);
  const setSv = (next: SeedVR2Cfg) => { setSvState(next); save("h3studio-post-sv", next); };
  const setRtx = (next: RtxPostCfg) => { setRtxState(next); save("h3studio-post-rtx", next); };
  const setMethod = (next: Method) => { setMethodState(next); save("h3studio-post-method", next); };
  const setInterp = (next: boolean) => { setInterpState(next); save("h3studio-post-interp", next); };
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
    // Any segment with a take it uses, also one generating anew; one already being post-processed can queue another.
    .filter((r): r is typeof r & { take: NonNullable<typeof r.take> } => !!r.take);
  const chosen = rows.filter((r) => sel[r.seg.id]);
  const pickable = rows;
  const all = pickable.length > 0 && chosen.length === pickable.length;
  const focus = rows.find((r) => r.seg.id === focusId) ?? rows[0];
  const focusDims = parseDims(focus?.take.genDims ?? null);
  const svEff: SeedVR2Cfg = svScaleSet || !focusDims ? sv : { ...sv, scale: defaultPostScale(focusDims) };
  const scale = method === "rtx" ? rtx.scale : method === "seedvr2" ? svEff.scale : 1;
  const interp = method === "interp" || interpAfter;
  const what = [method === "rtx" ? `快速放大 ×${scale}` : method === "seedvr2" ? `精修放大 ×${scale}` : "", interp ? "插帧 48fps" : ""].filter(Boolean).join(" + ");
  // Size lines on the short side for every chosen take (the shown one until some are chosen): above 2K is refused.
  const outs = method === "interp" ? [] : (chosen.length ? chosen : focus ? [focus] : []).flatMap((r) => {
    const d = parseDims(r.take.genDims);
    return d ? [{ name: r.seg.name, out: scaleDims(d, scale) }] : [];
  });
  const over = outs.filter((o) => postSizeLevel(o.out) === "over");
  const big = outs.filter((o) => postSizeLevel(o.out) === "warn");
  const sizes = (xs: typeof outs) => xs.map((o) => `「${o.name}」${dimsLabel(o.out)}`).join("，");
  const toggle = (id: string) => setSel((s) => ({ ...s, [id]: !s[id] }));
  const submit = async () => {
    if (!chosen.length || submitting || over.length) return;
    setSubmitting(true);
    const body = { segmentIds: chosen.map((r) => r.seg.id), ...(method === "rtx" ? { rtx } : method === "seedvr2" ? { sv: svEff } : {}), interp };
    const ok = await run(api.post(`/api/videos/${videoId}/post`, body), `已提交 ${what} · ${chosen.length} 个片段，完成后作为新版本并设为拼接使用`);
    setSubmitting(false);
    if (ok) close();
  };
  const check: React.CSSProperties = { width: 15, height: 15, accentColor: "var(--color-accent)" };
  const stage: React.CSSProperties = { background: "var(--color-accent-800)", color: "var(--color-accent-200)", display: "flex", alignItems: "center", justifyContent: "center" };
  return (
    <Dialog width={1080} onClose={close} corners={false} style={{ height: "min(720px,92vh)", padding: 0, gap: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "14px 18px", borderBottom: "1px solid var(--color-divider)" }}>
        <span className="dialog-title" style={{ flex: 1 }}>后处理 · 放大 / 插帧</span>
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
                const on = !!sel[r.seg.id];
                return (
                  <div key={r.seg.id} onClick={() => setFocusId(r.seg.id)} style={{ display: "flex", alignItems: "center", gap: 10, padding: 6, borderRadius: 8, cursor: "pointer", border: `1px solid ${focus.seg.id === r.seg.id ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
                    <input type="checkbox" checked={on} onChange={() => toggle(r.seg.id)} onClick={(e) => e.stopPropagation()} style={{ ...check, flex: "none", marginLeft: 4 }} />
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
                      {interp && r.take.fps !== 24 && <span style={{ fontSize: 10, color: "var(--color-neutral-700)" }}>已是 {r.take.fps} fps，不能再插帧</span>}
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
              {focus.busy && <span className="tag tag-neutral" style={{ fontSize: 10, padding: "0 6px" }}>后处理中</span>}
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" }}>
                <input type="checkbox" checked={!!sel[focus.seg.id]} onChange={() => toggle(focus.seg.id)} style={check} />
                {sel[focus.seg.id] ? "已选择" : "选择此片段"}
              </label>
            </div>
            <div style={{ ...stage, flex: "none", aspectRatio: "16/9", maxHeight: 300, background: "#000" }}>
              <video key={focus.take.id} src={fileUrl(focus.take.file)!} poster={focus.take.thumb ? fileUrl(focus.take.thumb)! : undefined} controls preload="metadata" playsInline style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px", borderRadius: 8, border: "1px solid var(--color-divider)" }}>
              <Seg<Method> small value={method} onChange={setMethod}
                options={[
                  { value: "interp", label: "插帧", title: "NVIDIA RTX 插帧，24 → 48 fps，几秒完成" },
                  { value: "rtx", label: "快速放大", title: "NVIDIA RTX 超分，几秒完成" },
                  { value: "seedvr2", label: "精修放大", title: "SeedVR2 生成式超分，会补出细节；较慢（几分钟）" },
                ]} />
              <span style={{ fontSize: 11, color: "var(--color-neutral-600)", lineHeight: 1.45 }}>
                {method === "interp"
                  ? "NVIDIA RTX 插帧（HIGH）：每两帧之间生成一帧，24 → 48 fps，动作更顺滑，几秒完成；尺寸、时长和声音不变。帧率不同的片段不能一起导出。"
                  : method === "rtx"
                    ? "NVIDIA RTX 去模糊 + 超分，几秒完成。只做锐化和放大，不会像 SeedVR2 那样生成新细节；大片虚化的背景可能出现轻微色块。"
                    : "SeedVR2 对片段当前拼接版本做超分精修，会补出细节，较慢。"}
                结果作为该片段的新历史版本并自动设为拼接使用，原版本保留。
              </span>
              {method !== "interp" && (
                <label title="放大之后再做 NVIDIA RTX 插帧，24 → 48 fps；帧率不同的片段不能一起导出" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                  <input type="checkbox" checked={interpAfter} onChange={(e) => setInterp(e.target.checked)} style={check} />放大后同时插帧（24 → 48 fps）
                </label>
              )}
              {method === "interp" ? null : method === "rtx" ? (
                <div style={{ display: "flex", alignItems: "center", gap: "var(--space-4)", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>放大倍数
                    <Seg<number> small value={rtx.scale} onChange={(v) => setRtx({ ...rtx, scale: v })} options={RTX_SCALES.map((k) => ({ value: k, label: `×${k}`, title: `放大 ${k} 倍` }))} />
                  </div>
                  <label title="放大前先做一遍 RTX 去模糊（Deblur）；片段已开清晰增强时可以关掉" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                    <input type="checkbox" checked={rtx.deblur} onChange={(e) => setRtx({ ...rtx, deblur: e.target.checked })} style={check} />先去模糊
                  </label>
                </div>
              ) : <SeedVR2Fields sv={svEff} set={(x) => { if (x.scale !== undefined) setSvScaleSet(true); setSv({ ...svEff, ...x }); }} reset={() => { setSvScaleSet(false); setSv(DEF_SV); }}
                fit1080={focusDims ? () => { setSvScaleSet(true); setSv({ ...svEff, scale: fit1080Scale(focusDims) }); } : undefined} />}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", padding: "12px 14px", borderRadius: 8, background: "var(--color-neutral-100)" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>当前</span><span style={{ fontSize: 18, fontWeight: 700 }}>{focus.take.genDims} · {focus.take.fps}fps</span></div>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>处理后</span><span style={{ fontSize: 18, fontWeight: 700, color: "var(--color-accent-800)" }}>{upLabel(focus.take.genDims, scale)} · {interp && focus.take.fps === 24 ? 48 : focus.take.fps}fps</span></div>
              <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{clock(focus.take.durationSec)}</span>
            </div>
            {over.length > 0 ? (
              <div style={{ padding: "10px 12px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, lineHeight: 1.45 }}>
                放大后超过 2K（2560×1440 的像素数）上限：{sizes(over)}。请调小倍数。</div>
            ) : big.length > 0 && (
              <div style={{ padding: "10px 12px", borderRadius: 7, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)", fontSize: 12, lineHeight: 1.45 }}>
                放大后超过 1080p（1920×1080 的像素数）：{sizes(big)}。处理会更慢、更占显存。</div>
            )}
          </div>
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--space-2)", padding: "12px 18px", borderTop: "1px solid var(--color-divider)" }}>
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={() => void submit()} disabled={!chosen.length || submitting || over.length > 0}>
          {submitting ? "提交中…" : chosen.length ? `处理 ${chosen.length} 个片段` : "请选择片段"}
        </button>
      </div>
    </Dialog>
  );
}
