"use client";
import { PALETTES } from "@/lib/palette";
import { usePalette } from "./usePalette";

/** 主题配色 choices, three a row: each palette's swatches and name; the chosen one is outlined in its accent. */
export function PaletteChoices({ large = false }: { large?: boolean }) {
  const [palette, choose] = usePalette();
  const dot = large ? 16 : 12;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: large ? 8 : 6 }}>
      {PALETTES.map((p) => {
        const on = p.id === palette;
        return (
          <button key={p.id} onClick={() => choose(p.id)} aria-pressed={on} title={`${p.name} · ${p.desc}`}
            style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: large ? 7 : 5, padding: large ? "9px 10px" : "7px 8px", borderRadius: large ? 10 : 8, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
            <span style={{ display: "flex" }}>
              {p.swatches.map((c, i) => <span key={c} style={{ width: dot, height: dot, borderRadius: "50%", background: c, border: "1px solid rgba(0,0,0,.12)", marginLeft: i ? -4 : 0 }} />)}
            </span>
            <span style={{ fontSize: large ? 13 : 11.5, fontWeight: on ? 700 : 600, whiteSpace: "nowrap" }}>{p.name}</span>
          </button>
        );
      })}
    </div>
  );
}
