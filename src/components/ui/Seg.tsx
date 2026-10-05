"use client";

export type SegOption<V> = { value: V; label: React.ReactNode; title?: string; count?: number; disabled?: boolean };
type Props<V> = { options: SegOption<V>[]; value: V; onChange: (v: V) => void; small?: boolean; style?: React.CSSProperties; optStyle?: React.CSSProperties; title?: string };

export function Seg<V extends string | number>({ options, value, onChange, small, style, optStyle, title }: Props<V>) {
  return (
    <div className="seg" title={title} style={{ ...(small ? { padding: 2 } : {}), ...style }}>
      {options.map((o) => (
        <label key={String(o.value)} className="seg-opt" title={o.title} style={{ ...(small ? { padding: "4px 9px", fontSize: 12 } : {}), ...(o.disabled ? { opacity: 0.45, cursor: "not-allowed" } : {}), ...optStyle }}>
          <input type="radio" checked={o.value === value} disabled={o.disabled} onChange={() => !o.disabled && onChange(o.value)} />
          {o.label}
          {o.count !== undefined && <span style={{ opacity: 0.65, fontSize: 11 }}>{o.count}</span>}
        </label>
      ))}
    </div>
  );
}
