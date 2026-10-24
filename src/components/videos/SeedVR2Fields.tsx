"use client";
import { useState } from "react";
import { SV_OPTS, type SeedVR2Cfg } from "@/lib/video-settings";
import { Icon } from "../ui/Icon";

/** Number field that keeps the raw text while typing and clamps to [min, max] on blur (design numH). */
export function NumField({ label, value, min, max, step, dec, onChange, disabled, style }: { label: React.ReactNode; value: number; min: number; max: number; step: number; dec?: boolean; onChange: (v: number) => void; disabled?: boolean; style?: React.CSSProperties }) {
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

export const switchTrack = (on: boolean, w: number, h: number): React.CSSProperties => ({ position: "relative", width: w, height: h, borderRadius: h / 2, background: on ? "var(--color-accent)" : "var(--color-neutral-300)", transition: "background .15s", flex: "none" });
export const switchKnob = (on: boolean, w: number, h: number): React.CSSProperties => ({ position: "absolute", top: 2, left: on ? w - h + 2 : 2, width: h - 4, height: h - 4, borderRadius: "50%", background: "#fff", boxShadow: "var(--shadow-sm)", transition: "left .15s" });

/** SeedVR2 parameters (后处理, design v24): scale_multiplier / denoise, the rest under 高级设置; `fit1080` sets 1080p. */
export function SeedVR2Fields({ sv, set, reset, fit1080 }: { sv: SeedVR2Cfg; set: (x: Partial<SeedVR2Cfg>) => void; reset: () => void; fit1080?: () => void }) {
  const [adv, setAdv] = useState(false);
  const half = { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8 } as const;
  return (
    <>
      <div style={half}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 6, minWidth: 0 }}>
          <div style={{ flex: 1, minWidth: 0 }}><NumField label="scale_multiplier" value={sv.scale} min={1} max={4} step={0.25} dec onChange={(scale) => set({ scale })} /></div>
          {fit1080 && <button className="btn btn-secondary" onClick={fit1080} title="放大到 1080p（1920×1080 的像素数）" style={{ flex: "none", fontSize: 12, padding: "4px 10px", minHeight: 34 }}>1080p</button>}
        </div>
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
