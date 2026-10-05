"use client";
import type { Segment } from "@/lib/types";
import { EditableText } from "../ui/EditableText";
import { Icon, Spinner } from "../ui/Icon";
import { Seg } from "../ui/Seg";

type Props = { seg: Segment; busy: boolean; model: string; patch: (p: Partial<Segment>) => Promise<unknown> };

export function RewriteBlock({ seg, busy, model, patch }: Props) {
  const rw = seg.rewrite;
  const useRw = rw?.use === "rw";
  return (
    <>
      <div className="field">
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 5 }}>
          <label style={{ margin: 0, flex: 1, display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="sparkle" size={13} />AI 改写<span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{rw ? `· ${rw.meta}` : ""}</span>
            {useRw && <span className="tag tag-accent" style={{ fontSize: 10, padding: "0 6px" }}>生成使用</span>}
          </label>
          <button className="btn btn-ghost" onClick={() => patch({ rewrite: null })} disabled={busy || !rw} style={{ fontSize: 12, padding: "2px 6px" }}>清除</button>
        </div>
        <div style={{ position: "relative" }}>
          <EditableText multiline value={rw?.text ?? ""} onCommit={(text) => (rw ? patch({ rewrite: { ...rw, text } }) : undefined)} placeholder="改写结果" className="input"
            style={{ minHeight: 110, width: "100%", background: "var(--color-accent-100)", borderColor: useRw ? "var(--color-accent)" : "var(--color-divider)" }} />
          {busy && (
            <div style={{ position: "absolute", inset: 0, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 80%,transparent)", fontSize: 12, color: "var(--color-accent-700)" }}>
              <Spinner size={14} />{model} 改写中…
            </div>
          )}
        </div>
        {rw?.warnings.map((w, i) => <div key={i} style={{ marginTop: 4, fontSize: 11, color: "var(--color-neutral-700)" }}>⚠ {w}</div>)}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>生成使用</span>
        <Seg small value={useRw ? "rw" : "orig"} onChange={(use) => rw && patch({ rewrite: { ...rw, use } })}
          options={[{ value: "orig", label: "原始提示词" }, { value: "rw", label: "改写提示词", disabled: !rw }]} />
      </div>
    </>
  );
}
