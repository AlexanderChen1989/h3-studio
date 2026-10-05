"use client";
import { useState } from "react";
import { customRes, dimsLabel, isPresetRes, MP_MAX, MP_MIN, mpOf, RATIOS, RES_PRESETS, videoDims, type Ratio, type Res } from "@/lib/dims";
import { connects, finalDims, MotionSchema, type MotionCfg, type RefineCfg } from "@/lib/video-settings";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { staleReason } from "../vm";

const clampMp = (v: number) => Math.min(MP_MAX, Math.max(MP_MIN, Math.round((Number.isFinite(v) ? v : MP_MIN) * 100) / 100));

/** Number field that keeps the raw text while typing and clamps to [min, max] on blur (design numH). */
function NumField({ label, value, min, max, step, dec, onChange }: { label: string; value: number; min: number; max: number; step: number; dec?: boolean; onChange: (v: number) => void }) {
  const [raw, setRaw] = useState<string | null>(null);
  const norm = (n: number) => (dec ? Math.round(n * 100) / 100 : Math.round(n));
  return (
    <div className="field"><label>{label}</label>
      <input className="input" type="number" min={min} max={max} step={step} value={raw ?? value}
        onChange={(e) => { setRaw(e.target.value); const n = parseFloat(e.target.value); if (n >= min && n <= max) onChange(norm(n)); }}
        onBlur={(e) => { const n = parseFloat(e.target.value); onChange(norm(Number.isNaN(n) ? min : Math.min(max, Math.max(min, n)))); setRaw(null); }} />
    </div>
  );
}

/** Motion / Refine card: title, hint, switch, and the parameters while on. */
function ToggleCard({ title, hint, on, onToggle, children }: { title: string; hint: string; on: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px", borderRadius: 8, border: "1px solid var(--color-divider)" }}>
      <button onClick={onToggle} role="switch" aria-checked={on} style={{ display: "flex", alignItems: "center", gap: 10, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", cursor: "pointer", textAlign: "left" }}>
        <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}>
          <span style={{ fontWeight: 700, fontSize: 14 }}>{title}</span>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)", lineHeight: 1.45 }}>{hint}</span>
        </span>
        <span style={{ position: "relative", width: 38, height: 22, borderRadius: 11, background: on ? "var(--color-accent)" : "var(--color-neutral-300)", transition: "background .15s", flex: "none" }}>
          <span style={{ position: "absolute", top: 2, left: on ? 18 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", boxShadow: "var(--shadow-sm)", transition: "left .15s" }} />
        </span>
      </button>
      {on && children}
    </div>
  );
}

export function OutputDialog({ videoId }: { videoId: string }) {
  const { state, close, run } = useWb();
  const video = state.videos.find((v) => v.id === videoId);
  const [ratio, setRatio] = useState<Ratio>(video?.ratio ?? "16:9");
  const [res, setRes] = useState<Res>(video?.res ?? "720P");
  const [lastCustom, setLastCustom] = useState(() => (video && !isPresetRes(video.res) ? mpOf(video.res) : 0.6));
  const [draft, setDraft] = useState<string | null>(null);
  const [motion, setMotion] = useState<MotionCfg>(() => video?.motion ?? { ctx: 22, actx: 22 });
  const [refine, setRefine] = useState<RefineCfg>(() => video?.refine ?? { on: false, scale: 1.5, steps: 4, denoise: 0.3 });
  if (!video) return null;
  const isCustom = !isPresetRes(res);
  const cmp = isCustom ? mpOf(res) : lastCustom;
  const out = videoDims(ratio, res);
  const target = dimsLabel(out);
  const fin = finalDims(ratio, res, refine);
  const segs = state.segments.filter((s) => s.videoId === videoId).sort((a, b) => a.position - b.position);
  const next = { ...video, ratio, res, motion, refine };
  const stale = segs.filter((s, i) => staleReason(s, next, i) !== null).length;
  const motionErr = MotionSchema.safeParse(motion).error?.issues[0]?.message;
  const connected = segs.filter((s, i) => connects(s, i)).length;
  const setM = (x: Partial<MotionCfg>) => setMotion((m) => ({ ...m, ...x }));
  const setR = (x: Partial<RefineCfg>) => setRefine((r) => ({ ...r, ...x }));
  const hasFrames = segs.some((s) => s.mode === "frames");
  const card = (on: boolean): React.CSSProperties => ({ position: "relative", display: "flex", flexDirection: "column", gap: 2, padding: "8px 10px", borderRadius: 8, cursor: "pointer", border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" });
  const setCustom = (raw: string, commit: boolean) => {
    const n = parseFloat(raw);
    if (commit || (n >= MP_MIN && n <= MP_MAX)) {
      const v = clampMp(n);
      setRes(customRes(v));
      setLastCustom(v);
      setDraft(commit ? null : raw);
    } else setDraft(raw);
  };
  const save = async () => {
    if (await run(api.patch(`/api/videos/${videoId}`, { ratio, res, motion, refine }), `输出设置已更新 · ${ratio} · ${dimsLabel(fin)}`)) close();
  };
  return (
    <Dialog width={680} onClose={close} style={{ maxHeight: "92vh", overflow: "auto" }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>视频输出设置</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ fontSize: 13, color: "var(--color-neutral-700)", marginTop: -6 }}>对整个视频生效，所有片段按此画幅、分辨率及 Motion / Refine 设置由 MiniMax H3 生成。</div>
      <div className="field"><label>画幅</label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(84px,1fr))", gap: "var(--space-2)" }}>
          {RATIOS.map((o) => {
            const [a, b] = o.r.split(":").map(Number);
            const on = o.r === ratio;
            return (
              <button key={o.r} onClick={() => setRatio(o.r)} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "12px 6px 10px", borderRadius: 8, font: "inherit", color: "inherit", cursor: "pointer", border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
                <span style={{ height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ width: Math.round(a >= b ? 40 : (40 * a) / b), height: Math.round(a >= b ? (40 * b) / a : 40), borderRadius: 5, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-neutral-500)"}`, background: on ? "var(--color-accent-200)" : "transparent" }} />
                </span>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{o.r}</span>
                <span style={{ fontSize: 10, color: "var(--color-neutral-600)" }}>{o.hint}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="field"><label>分辨率</label>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: "var(--space-2)" }}>
            {RES_PRESETS.map((o) => (
              <label key={o.v} style={card(res === o.v)}>
                <input type="radio" checked={res === o.v} onChange={() => { setRes(o.v); setDraft(null); }} style={{ position: "absolute", opacity: 0, pointerEvents: "none" }} />
                <span style={{ fontSize: 13, fontWeight: 600 }}>{o.v}</span>
                <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{o.hint} · {o.mp.toFixed(2)}MP</span>
              </label>
            ))}
            <label style={card(isCustom)}>
              <input type="radio" checked={isCustom} onChange={() => setRes(customRes(cmp))} style={{ position: "absolute", opacity: 0, pointerEvents: "none" }} />
              <span style={{ fontSize: 13, fontWeight: 600 }}>自定义</span>
              <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{MP_MIN}–{MP_MAX}MP</span>
            </label>
          </div>
          {isCustom && (
            <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)" }}>
              <input type="range" min={MP_MIN} max={MP_MAX} step={0.01} value={cmp} onChange={(e) => setCustom(e.target.value, false)} style={{ flex: 1, accentColor: "var(--color-accent)" }} />
              <input className="input" type="number" min={MP_MIN} max={MP_MAX} step={0.01} value={draft ?? cmp.toFixed(2)} onChange={(e) => setCustom(e.target.value, false)} onBlur={(e) => setCustom(e.target.value, true)} style={{ width: 76, textAlign: "center" }} />
              <span style={{ fontSize: 13, color: "var(--color-neutral-700)" }}>MP</span>
            </div>
          )}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: "var(--space-3)" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px", borderRadius: 8, border: "1px solid var(--color-divider)" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontWeight: 700, fontSize: 14 }}>Motion · 运动衔接参数</span>
            <span style={{ fontSize: 11, color: "var(--color-neutral-600)", lineHeight: 1.45 }}>片段引用前一片段尾部帧与音频时使用。默认每个片段都衔接，可在片段编辑器中单独关闭；第一个片段无前序，不衔接。</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <NumField label="context_length" value={motion.ctx} min={1} max={64} step={1} onChange={(ctx) => setM({ ctx })} />
            <NumField label="audio_context_length" value={motion.actx} min={1} max={64} step={1} onChange={(actx) => setM({ actx })} />
          </div>
          {motionErr && <span style={{ fontSize: 11, color: "var(--color-accent-800)" }}>{motionErr}</span>}
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>当前 {connected} / {Math.max(0, segs.length - 1)} 个片段衔接前序</span>
        </div>
        <ToggleCard title="Refine · 精修放大" hint="生成后直接在 latent 中放大并精修，输出更高分辨率" on={refine.on} onToggle={() => setR({ on: !refine.on })}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8 }}>
            <NumField label="Scale" value={refine.scale} min={1} max={2} step={0.05} dec onChange={(scale) => setR({ scale })} />
            <NumField label="Steps" value={refine.steps} min={1} max={20} step={1} onChange={(steps) => setR({ steps })} />
            <NumField label="Denoise" value={refine.denoise} min={0.05} max={1} step={0.05} dec onChange={(denoise) => setR({ denoise })} />
          </div>
        </ToggleCard>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", padding: "12px 14px", borderRadius: 8, background: "var(--color-neutral-100)" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>生成尺寸</span>
          <span style={{ fontSize: 20, fontWeight: 700 }}>{target}</span>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>实际 {((out.width * out.height) / 1e6).toFixed(2)} MP · 宽高均为 8 的倍数</span>
        </div>
        {refine.on && (
          <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}>
            <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>Refine 后最终尺寸</span>
            <span style={{ fontSize: 20, fontWeight: 700, color: "var(--color-accent-800)" }}>{dimsLabel(fin)}</span>
          </div>
        )}
        <span style={{ fontSize: 12, color: "var(--color-neutral-700)", textAlign: "right" }}>24 fps · 片段 5–15s</span>
      </div>
      {hasFrames && <div style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-700)" }}>提示：首尾帧图片会按画幅居中裁剪，请确保首帧构图与所选画幅一致。</div>}
      {stale > 0 && <div style={{ padding: "10px 12px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, lineHeight: 1.45 }}>更改后，{stale} 个已完成片段需要按新设置（分辨率 / Motion / Refine）重新生成才能导出。</div>}
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={save} disabled={!!motionErr}>保存</button>
      </div>
    </Dialog>
  );
}
