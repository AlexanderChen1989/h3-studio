"use client";
import { useState } from "react";
import { IMAGE_MAX_MP, IMAGE_MP_LEVELS, IMAGE_PRESET_RATIOS, IMAGE_WH_MAX, IMAGE_WH_MIN, imageSize, type ImageSizeSpec } from "@/lib/image-size";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { sizeAspect } from "../vm";

const shape = (a: number, b: number, m: number) => ({ w: Math.round(a >= b ? m : (m * a) / b), h: Math.round(a >= b ? (m * b) / a : m) });
const picked = (on: boolean) => ({ border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" });
/** Number inputs may be cleared while typing; an empty field is NaN (and invalid) rather than 0. */
const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));
const shown = (n: number) => (Number.isNaN(n) ? "" : n);

export type SrcText = { label: string; hint: string; missing: string };
export const REF_SRC: SrcText = { label: "跟随原图", hint: "按参考图 @1 比例", missing: "输出尺寸与参考图 @1 一致" };

/** 比例与分辨率 (design v13): 比例 buttons, then 尺寸 as MP levels, 自定义像素数目 or 自定义宽 × 高. */
export function ImageSizeDialog({ value, isEdit, src, srcText = REF_SRC, onSave, onClose }: { value: ImageSizeSpec; isEdit: boolean; src?: { width: number; height: number }; srcText?: SrcText; onSave: (s: ImageSizeSpec) => void; onClose: () => void }) {
  const [d, setD] = useState<ImageSizeSpec>(() => (!isEdit && value.ratio === "src" ? { ...value, ratio: "16:9" } : value));
  const set = (x: Partial<ImageSizeSpec>) => setD((o) => ({ ...o, ...x }));
  const ratios = IMAGE_PRESET_RATIOS.filter((r) => isEdit || r !== "src");
  const wh = d.sm === "wh", follow = !wh && d.ratio === "src";
  /** Choosing a 尺寸 while following the source switches to 16:9 (design fixR). */
  const fixR = d.ratio === "src" ? "16:9" : d.ratio;
  let result: { width: number; height: number } | null = null;
  let error: string | null = null;
  try { result = imageSize(d, src); } catch (e) { if (!(follow && !src)) error = (e as Error).message; }
  const [ra, rb] = sizeAspect(d, src);
  const big = shape(ra, rb, 48);
  const hint = wh ? `自定义宽高时忽略比例，宽高按 32 像素对齐（${IMAGE_WH_MIN}–${IMAGE_WH_MAX}，最多 ${IMAGE_MAX_MP} MP）。`
    : follow ? `${srcText.label}时输出与原图一致；选择尺寸会切换到 16:9。`
    : `按所选比例与像素数目计算，宽高按 32 像素对齐；像素数目 0.5–${IMAGE_MAX_MP} MP。`;
  const row = (on: boolean): React.CSSProperties => ({ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 8, cursor: "pointer", ...picked(on) });
  const radio: React.CSSProperties = { width: 16, height: 16, accentColor: "var(--color-accent)" };
  const box: React.CSSProperties = { width: 84, minHeight: 30, textAlign: "center" };
  return (
    <Dialog width={560} onClose={onClose} z={55} corners={false}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>比例与分辨率</span>
        <button className="btn btn-ghost btn-icon" onClick={onClose}><Icon name="x" /></button>
      </div>
      <div className="field"><label>比例</label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(76px,1fr))", gap: "var(--space-2)" }}>
          {ratios.map((r) => {
            const on = !wh && d.ratio === r;
            const sh = r === "src" ? { w: 28, h: 28 } : shape(...(r.split(":").map(Number) as [number, number]), 32);
            return (
              <button key={r} onClick={() => set({ ratio: r, sm: wh ? "mp" : d.sm })} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "10px 4px 8px", borderRadius: 8, font: "inherit", color: "inherit", cursor: "pointer", ...picked(on), opacity: wh ? 0.5 : 1 }}>
                <span style={{ height: 36, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ width: sh.w, height: sh.h, borderRadius: 4, border: `1.5px ${r === "src" ? "dashed" : "solid"} ${on ? "var(--color-accent)" : "var(--color-neutral-500)"}`, background: on ? "var(--color-accent-200)" : "transparent" }} />
                </span>
                <span style={{ fontSize: 12, fontWeight: 600 }}>{r === "src" ? srcText.label : r}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="field"><label>尺寸</label>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: "var(--space-2)" }}>
            {IMAGE_MP_LEVELS.map((m) => (
              <button key={m} onClick={() => set({ mp: m, sm: "mp", ratio: fixR })} style={{ padding: "8px 4px", borderRadius: 8, font: "inherit", fontSize: 13, fontWeight: 600, color: "inherit", cursor: "pointer", ...picked(!follow && d.sm === "mp" && d.mp === m) }}>{m}MP</button>
            ))}
          </div>
          <label style={row(!follow && d.sm === "cmp")}>
            <input type="radio" checked={!follow && d.sm === "cmp"} onChange={() => set({ sm: "cmp", ratio: fixR })} style={radio} />
            <span style={{ fontSize: 13, flex: 1 }}>自定义像素数目</span>
            <input className="input" type="number" min={0.5} max={IMAGE_MAX_MP} step={0.1} value={shown(d.cmp)} onFocus={() => set({ sm: "cmp", ratio: fixR })} onChange={(e) => set({ sm: "cmp", ratio: fixR, cmp: num(e.target.value) })} style={box} />
            <span style={{ fontSize: 13, color: "var(--color-neutral-700)", width: 22 }}>MP</span>
          </label>
          <label style={row(wh)}>
            <input type="radio" checked={wh} onChange={() => set({ sm: "wh" })} style={radio} />
            <span style={{ fontSize: 13, flex: 1 }}>自定义宽 × 高</span>
            <input className="input" type="number" min={IMAGE_WH_MIN} max={IMAGE_WH_MAX} step={32} value={shown(d.cw)} onFocus={() => set({ sm: "wh" })} onChange={(e) => set({ sm: "wh", cw: num(e.target.value) })} style={box} />
            <span style={{ fontWeight: 700, color: "var(--color-neutral-600)" }}>×</span>
            <input className="input" type="number" min={IMAGE_WH_MIN} max={IMAGE_WH_MAX} step={32} value={shown(d.ch)} onFocus={() => set({ sm: "wh" })} onChange={(e) => set({ sm: "wh", ch: num(e.target.value) })} style={box} />
            <span style={{ fontSize: 13, color: "var(--color-neutral-700)", width: 22 }}>px</span>
          </label>
          <div style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{hint}</div>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-4)", padding: "12px 14px", borderRadius: 8, background: "var(--color-neutral-100)" }}>
        <span style={{ width: 56, height: 56, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
          <span style={{ width: big.w, height: big.h, borderRadius: 5, border: "1.5px solid var(--color-accent)", background: "var(--color-accent-200)" }} />
        </span>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>输出尺寸</span>
          <span style={{ fontSize: 20, fontWeight: 700 }}>{result ? `${result.width}×${result.height}` : follow ? srcText.label : "—"}</span>
          <span style={{ fontSize: 12, color: error ? "var(--color-accent-800)" : "var(--color-neutral-700)" }}>
            {error ?? (result ? `${follow ? srcText.hint : wh ? "自定义宽高" : `${ra}:${rb}`} · 约 ${((result.width * result.height) / 1e6).toFixed(2)} MP` : follow ? srcText.missing : "")}
          </span>
        </div>
      </div>
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={onClose}>取消</button>
        <button className="btn btn-primary" disabled={!!error} onClick={() => onSave(d)}>确定</button>
      </div>
    </Dialog>
  );
}
