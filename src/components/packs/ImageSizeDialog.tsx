"use client";
import { useState } from "react";
import { IMAGE_MP_LEVELS, IMAGE_PRESET_RATIOS, imageSize, type ImageSizeSpec } from "@/lib/image-size";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Seg } from "../ui/Seg";

type Draft = { mode: "preset" | "custom"; ratio: string; mp: number; cw: number; ch: number; cmp: number };
const shape = (a: number, b: number, m: number) => ({ w: Math.round(a >= b ? m : (m * a) / b), h: Math.round(a >= b ? (m * b) / a : m) });

export function toDraft(s: ImageSizeSpec): Draft {
  return s.mode === "preset" ? { mode: "preset", ratio: s.ratio, mp: s.mp, cw: 16, ch: 9, cmp: 2 } : { mode: "custom", ratio: "16:9", mp: 2, cw: s.cw, ch: s.ch, cmp: s.cmp };
}
export function fromDraft(d: Draft): ImageSizeSpec {
  return d.mode === "preset" ? { mode: "preset", ratio: d.ratio, mp: d.mp } : { mode: "custom", cw: d.cw, ch: d.ch, cmp: d.cmp };
}

export type SrcText = { label: string; hint: string; missing: string };
export const REF_SRC: SrcText = { label: "跟随原图", hint: "按参考图 @1 比例", missing: "输出尺寸与参考图 @1 一致" };

export function ImageSizeDialog({ value, isEdit, src, srcText = REF_SRC, onSave, onClose }: { value: ImageSizeSpec; isEdit: boolean; src?: { width: number; height: number }; srcText?: SrcText; onSave: (s: ImageSizeSpec) => void; onClose: () => void }) {
  const [d, setD] = useState<Draft>(toDraft(value));
  const set = (x: Partial<Draft>) => setD((o) => ({ ...o, ...x }));
  const ratios = IMAGE_PRESET_RATIOS.filter((r) => isEdit || r !== "src");
  let result: { width: number; height: number } | null = null;
  let error: string | null = null;
  const follow = d.mode === "preset" && d.ratio === "src";
  try { result = imageSize(fromDraft(d), src); } catch (e) { if (!(follow && !src)) error = (e as Error).message; }
  const [ra, rb] = d.mode === "custom" ? [d.cw || 1, d.ch || 1] : follow ? (src ? [src.width, src.height] : [1, 1]) : d.ratio.split(":").map(Number);
  const big = shape(ra, rb, 48);
  return (
    <Dialog width={560} onClose={onClose} z={55} corners={false}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>比例与分辨率</span>
        <button className="btn btn-ghost btn-icon" onClick={onClose}><Icon name="x" /></button>
      </div>
      <Seg value={d.mode} onChange={(mode) => set({ mode })} style={{ alignSelf: "flex-start" }} options={[{ value: "preset", label: "预设" }, { value: "custom", label: "自定义" }]} />
      {d.mode === "preset" && (
        <>
          <div className="field"><label>比例</label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(76px,1fr))", gap: "var(--space-2)" }}>
              {ratios.map((r) => {
                const on = d.ratio === r;
                const sh = r === "src" ? { w: 28, h: 28 } : shape(...(r.split(":").map(Number) as [number, number]), 32);
                return (
                  <button key={r} onClick={() => set({ ratio: r })} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "10px 4px 8px", borderRadius: 8, font: "inherit", color: "inherit", cursor: "pointer", border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
                    <span style={{ height: 36, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <span style={{ width: sh.w, height: sh.h, borderRadius: 4, border: `1.5px ${r === "src" ? "dashed" : "solid"} ${on ? "var(--color-accent)" : "var(--color-neutral-500)"}`, background: on ? "var(--color-accent-200)" : "transparent" }} />
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{r === "src" ? srcText.label : r}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {!follow && (
            <div className="field"><label>像素数目</label>
              <Seg value={d.mp} onChange={(mp) => set({ mp })} options={IMAGE_MP_LEVELS.map((m) => ({ value: m, label: `${m}MP` }))} />
            </div>
          )}
        </>
      )}
      {d.mode === "custom" && (
        <>
          <div style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="field"><label>自定义比例（宽 : 高）</label>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input className="input" type="number" min={1} max={99} value={d.cw} onChange={(e) => set({ cw: Number(e.target.value) })} style={{ width: 72, textAlign: "center" }} />
                <span style={{ fontWeight: 700, color: "var(--color-neutral-600)" }}>:</span>
                <input className="input" type="number" min={1} max={99} value={d.ch} onChange={(e) => set({ ch: Number(e.target.value) })} style={{ width: 72, textAlign: "center" }} />
              </div>
            </div>
            <div className="field"><label>像素数目（百万像素，如 2 = 2M）</label>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input className="input" type="number" min={0.5} max={2.4} step={0.1} value={d.cmp} onChange={(e) => set({ cmp: Number(e.target.value) })} style={{ width: 96, textAlign: "center" }} />
                <span style={{ fontSize: 13, color: "var(--color-neutral-700)" }}>MP</span>
              </div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: "var(--color-neutral-600)", marginTop: -4 }}>宽高会按 32 像素对齐；像素数目范围 0.5–2.4 MP。</div>
        </>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-4)", padding: "12px 14px", borderRadius: 8, background: "var(--color-neutral-100)" }}>
        <span style={{ width: 56, height: 56, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
          <span style={{ width: big.w, height: big.h, borderRadius: 5, border: "1.5px solid var(--color-accent)", background: "var(--color-accent-200)" }} />
        </span>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>输出尺寸</span>
          <span style={{ fontSize: 20, fontWeight: 700 }}>{result ? `${result.width}×${result.height}` : follow ? srcText.label : "—"}</span>
          <span style={{ fontSize: 12, color: error ? "var(--color-accent-800)" : "var(--color-neutral-700)" }}>
            {error ?? (result ? `${follow ? srcText.hint : `${ra}:${rb}`} · 约 ${((result.width * result.height) / 1e6).toFixed(2)} MP` : follow ? srcText.missing : "")}
          </span>
        </div>
      </div>
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={onClose}>取消</button>
        <button className="btn btn-primary" disabled={!!error} onClick={() => onSave(fromDraft(d))}>确定</button>
      </div>
    </Dialog>
  );
}
