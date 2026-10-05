"use client";
import { recipeFor } from "@/lib/run-mode";
import { useWb } from "../ctx";
import { Icon } from "../ui/Icon";
import { TOOLS } from "./tools";

export function ToolsView() {
  const { state, open } = useWb();
  const devOnly = !state.settings.features.tools.prod;
  return (
    <div style={{ flex: 1, overflow: "auto", padding: "var(--space-8)" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        <div style={{ marginBottom: "var(--space-6)" }}>
          <h6 style={{ color: "var(--color-accent-700)" }}>{devOnly ? "Tools · 仅 Dev 模式" : "Tools"}</h6>
          <h2 style={{ margin: 0 }}>功能</h2>
          <p className="text-muted" style={{ margin: "4px 0 0", fontSize: 14 }}>独立的 ComfyUI 工作流应用，直接读写资源包。</p>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: "var(--space-4)" }}>
          {TOOLS.map((t) => (
            <button key={t.id} onClick={() => open(t.modal)} className="card hov-tint" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "var(--space-3)", textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer" }}>
              <span style={{ width: 48, height: 48, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-700)" }}><Icon name={t.icon} size={22} /></span>
              <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ fontWeight: 700, fontSize: 16 }}>{t.name}</span>
                <span style={{ fontSize: 13, lineHeight: 1.5, color: "var(--color-neutral-700)" }}>{t.desc}</span>
              </span>
              <span style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 11, color: "var(--color-neutral-600)" }}>
                <span className="tag tag-neutral" style={{ fontSize: 11 }}>{t.io}</span>
                <span style={{ fontFamily: "var(--font-mono,monospace)", alignSelf: "center" }}>{recipeFor(state.settings, t.cap).label}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
