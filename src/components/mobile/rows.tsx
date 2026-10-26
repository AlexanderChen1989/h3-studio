import { useEffect, useRef, useState } from "react";
import { MIcon } from "./MIcon";
import { DANGER, Switch } from "./ui";

/**
 * The design's setting rows (round 3, SW / NUM / SEL / TXT in EmployeeMobileApp): a label with an optional line
 * under it and the control on the right, in a `.m-rows` card. Shared by the 输出设置, 后处理, AI 生图, 音色, FaceSwap,
 * 默认设置 and 管理员配置 sheets.
 */

export const sectionTitle: React.CSSProperties = { fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" };
const box: React.CSSProperties = { flex: "none", minHeight: 40, borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)", color: "var(--color-text)", font: "inherit", fontSize: 14 };
const step: React.CSSProperties = { width: 40, height: 40, padding: 0, borderRadius: 10, border: "1px solid var(--color-divider)", background: "var(--color-surface)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" };

/** A titled block of a sheet (画幅, 分辨率, 片段…), with an optional action on the right of the title. */
export function Section({ title, right, children }: { title: React.ReactNode; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: right ? 36 : undefined }}><span style={{ ...sectionTitle, flex: 1 }}>{title}</span>{right}</div>
      {children}
    </div>
  );
}

export function Rows({ children }: { children: React.ReactNode }) {
  return <div className="m-rows">{children}</div>;
}

function Row({ label, sub, disabled, children }: { label: React.ReactNode; sub?: React.ReactNode; disabled?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 54, padding: "5px 10px 5px 14px", opacity: disabled ? 0.45 : 1 }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        <span style={{ fontSize: 14 }}>{label}</span>
        {sub && <span style={{ fontSize: 11, lineHeight: 1.4, color: "var(--color-neutral-600)" }}>{sub}</span>}
      </div>
      {children}
    </div>
  );
}

export function SwitchRow({ label, sub, on, onChange, disabled }: { label: string; sub?: React.ReactNode; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return <Row label={label} sub={sub} disabled={disabled}><Switch on={on} onClick={() => onChange(!on)} disabled={disabled} label={label} /></Row>;
}

/**
 * A − value + stepper (design NUM): clamped to [min, max] on the `step` grid. Each tap counts from the last tap,
 * not from the last poll, so quick taps add up (the owner queues the saves).
 */
export function NumRow({ label, sub, value, min, max, step: st = 1, unit = "", onChange, disabled }: { label: string; sub?: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; disabled?: boolean }) {
  const clamp = (v: number) => Number((Math.round(Math.min(max, Math.max(min, v)) / st) * st).toFixed(st < 1 ? 2 : 0));
  const cur = useRef(value);
  const [shown, setShown] = useState(value);
  useEffect(() => { cur.current = value; setShown(value); }, [value]);
  const by = (d: number) => { const v = clamp(cur.current + d); if (v === cur.current) return; cur.current = v; setShown(v); onChange(v); };
  return (
    <Row label={label} sub={sub} disabled={disabled}>
      <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 2 }}>
        <button style={step} aria-label={`减少${label}`} disabled={disabled || shown <= min} onClick={() => by(-st)}><MIcon name="minus" size={18} /></button>
        <span style={{ minWidth: 50, textAlign: "center", fontWeight: 800, fontSize: 15 }}>{shown}{unit}</span>
        <button style={step} aria-label={`增加${label}`} disabled={disabled || shown >= max} onClick={() => by(st)}><MIcon name="plus" size={16} /></button>
      </div>
    </Row>
  );
}

export function SelectRow<T extends string>({ label, sub, value, options, onChange, disabled }: { label: string; sub?: React.ReactNode; value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <Row label={label} sub={sub} disabled={disabled}>
      <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)} style={{ ...box, maxWidth: "56%", padding: "0 8px" }}>
        {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
      </select>
    </Row>
  );
}

/**
 * A text field kept as typed while focused (the poll must not overwrite it) and handed to `onSave` on blur or Enter
 * — not on every keystroke (a ComfyUI address or a key) — and when it goes away unsaved (iOS keeps focus in the
 * field when ✕ or the back gesture closes the sheet). `live` instead reports every change (a form being filled);
 * `onDraft` reports what is typed so far (测试连接 tries the address as typed).
 */
export function TextRow({ label, sub, value, placeholder, onSave, onDraft, live, disabled, inputMode }: { label: string; sub?: React.ReactNode; value: string; placeholder?: string; onSave: (v: string) => void; onDraft?: (v: string) => void; live?: boolean; disabled?: boolean; inputMode?: "numeric" | "url" | "text" }) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setDraft(value); }, [value, focused]);
  const latest = useRef({ draft, value, onSave, live });
  latest.current = { draft, value, onSave, live };
  useEffect(() => () => { const l = latest.current; if (!l.live && l.draft !== l.value) l.onSave(l.draft); }, []);
  return (
    <Row label={label} sub={sub} disabled={disabled}>
      <input aria-label={label} value={draft} placeholder={placeholder} disabled={disabled} inputMode={inputMode}
        onChange={(e) => { setDraft(e.target.value); onDraft?.(e.target.value); if (live) onSave(e.target.value); }}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); if (!live && draft !== value) onSave(draft); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        style={{ ...box, width: "56%", boxSizing: "border-box", padding: "0 10px" }} />
    </Row>
  );
}

/** An info (grey) or warning (red) box under a section (design hasOff / hasBad / stale notes). */
export function Note({ tone = "info", children }: { tone?: "info" | "danger"; children: React.ReactNode }) {
  const danger = tone === "danger";
  return (
    <div style={{ display: "flex", gap: 6, padding: "9px 12px", borderRadius: 10, fontSize: 12, lineHeight: 1.5, background: danger ? `color-mix(in srgb,${DANGER} 9%,transparent)` : "var(--color-neutral-200)", color: danger ? DANGER : "var(--color-neutral-800)" }}>
      <span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name={danger ? "warn" : "info"} size={danger ? 13 : 14} /></span>
      <span>{children}</span>
    </div>
  );
}

/** 高级设置 · … / 收起高级设置. */
export function AdvToggle({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <button onClick={onToggle} className="m-link" style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 6, minHeight: 44, padding: "0 2px", fontSize: 14, fontWeight: 800 }}>
      <MIcon name={open ? "up" : "down"} size={16} />{open ? "收起高级设置" : label}
    </button>
  );
}

/** A square checkbox as the design draws them (导出, 后处理, 关联资源包). */
export function CheckBox({ on }: { on: boolean }) {
  return (
    <span style={{ flex: "none", width: 24, height: 24, boxSizing: "border-box", borderRadius: 7, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-neutral-400)"}`, background: on ? "var(--color-accent)" : "transparent", color: "var(--color-surface)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      {on && <MIcon name="check" size={15} w={2.4} />}
    </span>
  );
}

/** A sheet's bottom bar: an optional line above the main button. */
export function SheetFoot({ line, lineTone, children }: { line?: React.ReactNode; lineTone?: "muted" | "strong"; children: React.ReactNode }) {
  return (
    <div style={{ flex: "none", display: "flex", flexDirection: "column", gap: 6, padding: "10px 16px 6px", borderTop: "1px solid var(--color-divider)" }}>
      {line && <span style={{ fontSize: 12, textAlign: "center", fontWeight: lineTone === "strong" ? 700 : 400, color: lineTone === "strong" ? "var(--color-neutral-700)" : "var(--color-neutral-600)" }}>{line}</span>}
      {children}
    </div>
  );
}
