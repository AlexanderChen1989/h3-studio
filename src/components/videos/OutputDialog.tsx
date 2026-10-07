"use client";
import { useState } from "react";
import { customRes, dimsLabel, isPresetRes, MP_MAX, MP_MIN, mpOf, RATIOS, RES_PRESETS, videoDims, type Ratio, type Res } from "@/lib/dims";
import { connects, DEF_REFINE, DEF_SV, finalDims, MotionSchema, SV_OPTS, type MotionCfg, type RefineCfg, type SeedVR2Cfg } from "@/lib/video-settings";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Seg } from "../ui/Seg";
import { staleReason } from "../vm";

const clampMp = (v: number) => Math.min(MP_MAX, Math.max(MP_MIN, Math.round((Number.isFinite(v) ? v : MP_MIN) * 100) / 100));

/** Number field that keeps the raw text while typing and clamps to [min, max] on blur (design numH). */
function NumField({ label, value, min, max, step, dec, onChange, disabled, style }: { label: React.ReactNode; value: number; min: number; max: number; step: number; dec?: boolean; onChange: (v: number) => void; disabled?: boolean; style?: React.CSSProperties }) {
  const [raw, setRaw] = useState<string | null>(null);
  const norm = (n: number) => (dec ? Math.round(n * 100) / 100 : Math.round(n));
  return (
    <div className="field" style={style}><label style={{ display: "flex", alignItems: "center", gap: 6 }}>{label}</label>
      <input className="input" type="number" min={min} max={max} step={step} value={raw ?? value} disabled={disabled}
        onChange={(e) => { setRaw(e.target.value); const n = parseFloat(e.target.value); if (n >= min && n <= max) onChange(norm(n)); }}
        onBlur={(e) => { const n = parseFloat(e.target.value); onChange(norm(Number.isNaN(n) ? min : Math.min(max, Math.max(min, n)))); setRaw(null); }} />
    </div>
  );
}

function SelField<T extends string>({ label, value, opts, onChange, wide }: { label: string; value: T; opts: readonly T[]; onChange: (v: T) => void; wide?: boolean }) {
  return (
    <div className="field" style={wide ? { gridColumn: "1/-1" } : undefined}><label>{label}</label>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value as T)} style={wide ? { fontSize: 12 } : undefined}>
        {opts.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

const switchTrack = (on: boolean, w: number, h: number): React.CSSProperties => ({ position: "relative", width: w, height: h, borderRadius: h / 2, background: on ? "var(--color-accent)" : "var(--color-neutral-300)", transition: "background .15s", flex: "none" });
const switchKnob = (on: boolean, w: number, h: number): React.CSSProperties => ({ position: "absolute", top: 2, left: on ? w - h + 2 : 2, width: h - 4, height: h - 4, borderRadius: "50%", background: "#fff", boxShadow: "var(--shadow-sm)", transition: "left .15s" });

/** Refine · SeedVR2 parameters (design v23): scale_multiplier / denoise, the rest under 高级设置. */
function SeedVR2Fields({ sv, set, reset }: { sv: SeedVR2Cfg; set: (x: Partial<SeedVR2Cfg>) => void; reset: () => void }) {
  const [adv, setAdv] = useState(false);
  const half = { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8 } as const;
  return (
    <>
      <div style={half}>
        <NumField label="scale_multiplier" value={sv.scale} min={1} max={4} step={0.25} dec onChange={(scale) => set({ scale })} />
        <NumField label="denoise" value={sv.denoise} min={0} max={1} step={0.05} dec onChange={(denoise) => set({ denoise })} />
      </div>
      <button className="btn btn-ghost" onClick={() => setAdv(!adv)} style={{ alignSelf: "flex-start", fontSize: 12, padding: "2px 6px", minHeight: 24 }}>
        {adv ? "收起高级设置" : "高级设置 · 采样 / 种子 / 调色 / 模型"}
      </button>
      {adv && (
        <>
          <div style={half}>
            <SelField label="sampler_name" value={sv.sampler} opts={SV_OPTS.sampler} onChange={(sampler) => set({ sampler })} />
            <SelField label="scheduler" value={sv.scheduler} opts={SV_OPTS.scheduler} onChange={(scheduler) => set({ scheduler })} />
            <SelField label="color_correction_method" value={sv.color} opts={SV_OPTS.color} onChange={(color) => set({ color })} wide />
            <div style={{ gridColumn: "1/-1", display: "flex", alignItems: "flex-end", gap: 6 }}>
              <NumField style={{ flex: 1, minWidth: 0 }} value={sv.seed} min={0} max={1e15} step={1} disabled={sv.randSeed} onChange={(seed) => set({ seed })}
                label={<>seed<span style={{ flex: 1 }} /><button className="btn btn-ghost" onClick={() => set({ randSeed: !sv.randSeed })} style={{ fontSize: 11, padding: "0 6px", minHeight: 22 }}>{sv.randSeed ? "每次随机" : "固定种子"}</button></>} />
              <button className="btn btn-secondary btn-icon" onClick={() => set({ seed: Math.floor(Math.random() * 1e15) })} disabled={sv.randSeed} title="随机一个种子"><Icon name="dice" /></button>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <button onClick={() => set({ split: !sv.split })} role="switch" aria-checked={sv.split} style={{ display: "flex", alignItems: "center", gap: 10, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", cursor: "pointer", textAlign: "left" }}>
              <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>split_latent</span>
                <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>按时间分块处理，降低显存占用</span>
              </span>
              <span style={switchTrack(sv.split, 34, 20)}><span style={switchKnob(sv.split, 34, 20)} /></span>
            </button>
            {sv.split && <NumField label="split_latent_temporal_overlap" value={sv.overlap} min={0} max={16} step={1} onChange={(overlap) => set({ overlap })} />}
            <SelField label="unet_name" value={sv.unet} opts={SV_OPTS.unet} onChange={(unet) => set({ unet })} wide />
            <SelField label="vae_name" value={sv.vae} opts={SV_OPTS.vae} onChange={(vae) => set({ vae })} wide />
            <button className="btn btn-ghost" onClick={reset} style={{ alignSelf: "flex-start", fontSize: 12, padding: "2px 6px", minHeight: 24 }}>恢复默认参数</button>
          </div>
        </>
      )}
    </>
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
        <span style={switchTrack(on, 38, 22)}><span style={switchKnob(on, 38, 22)} /></span>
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
  const [refine, setRefine] = useState<RefineCfg>(() => video?.refine ?? DEF_REFINE);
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
  const setSV = (x: Partial<SeedVR2Cfg>) => setRefine((r) => ({ ...r, sv: { ...r.sv, ...x } }));
  const isSV = refine.method === "seedvr2";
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
        <ToggleCard title="Refine · 精修放大" hint="生成后放大并精修，输出更高分辨率 · Latent 或 SeedVR2" on={refine.on} onToggle={() => setR({ on: !refine.on })}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <Seg small style={{ alignSelf: "flex-start" }} optStyle={{ padding: "3px 10px" }} value={refine.method} onChange={(method) => setR({ method })}
              options={[{ value: "latent", label: "Latent 精修" }, { value: "seedvr2", label: "SeedVR2 放大" }]} />
            <span style={{ fontSize: 11, color: "var(--color-neutral-600)", lineHeight: 1.45 }}>
              {isSV ? "生成后对解码视频做 SeedVR2 超分精修，细节与清晰度更好，耗时更长" : "生成后直接在 latent 中放大并精修，速度快"}
            </span>
          </div>
          {isSV ? <SeedVR2Fields sv={refine.sv} set={setSV} reset={() => setR({ sv: { ...DEF_SV } })} /> : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8 }}>
              <NumField label="Scale" value={refine.scale} min={1} max={2} step={0.05} dec onChange={(scale) => setR({ scale })} />
              <NumField label="Steps" value={refine.steps} min={1} max={20} step={1} onChange={(steps) => setR({ steps })} />
              <NumField label="Denoise" value={refine.denoise} min={0.05} max={1} step={0.05} dec onChange={(denoise) => setR({ denoise })} />
            </div>
          )}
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
