"use client";
import { useState } from "react";
import type { Resource, Segment, Video } from "@/lib/types";
import { useWb } from "../ctx";
import { Icon } from "../ui/Icon";
import { Thumb } from "../ui/Thumb";
import { editorLayout, segRefs, segSubjects } from "../vm";

type L = ReturnType<typeof editorLayout>;
type TypeF = "all" | "image" | "video" | "audio";
const HINT = { text: "文字模式：点击资源预览", frames: "首尾帧模式：点击图片依次设为首帧、尾帧", ref: "引用模式：点击资源加入/移出引用，提示词中用 @1 @2 指代" } as const;

export function ResourcePanel({ L, video, cur, collapsed, toggle, onPick }: { L: L; video: Video; cur?: Segment; collapsed: boolean; toggle: () => void; onPick: (r: Resource) => void }) {
  const { state, open } = useWb();
  const [tab, setTab] = useState<string | null>(null);
  const [typeF, setTypeF] = useState<TypeF>("all");
  const linked = state.packs.filter((p) => video.packIds.includes(p.id));
  const tabId = tab === "other" || (tab && video.packIds.includes(tab)) ? tab : linked[0]?.id ?? "other";
  // 音色 are voices to clone, not material (design 2026-10-24): the 对白 panel picks them, not this panel.
  const pool = state.resources.filter((r) => r.type !== "voice" && (tabId === "other" ? !video.packIds.includes(r.packId) : r.packId === tabId));
  const shown = pool.filter((r) => typeF === "all" || r.type === typeF);
  // A 全局主体 is in use too (and cannot be picked again as a segment reference).
  const used = cur ? [...segRefs(cur), ...segSubjects(cur, state.subjects).map((j) => j.resId)] : [];
  const expandIcon = L.resLeft ? "fwd" : "back";
  const collapseIcon = L.resLeft ? "back" : "fwd";
  const tabs = [...linked.map((p) => ({ id: p.id, name: p.name, bs: "solid" })), { id: "other", name: "其他资源包", bs: "dashed" }];
  return (
    <section style={{ gridArea: "res", display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0, border: "0 solid var(--color-divider)", borderWidth: L.resBw }}>
      {collapsed ? (
        <button className="hov-tint" onClick={toggle} title="展开资源面板" style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--space-3)", padding: "var(--space-3) 0", border: 0, background: "none", font: "inherit", color: "var(--color-neutral-700)", cursor: "pointer" }}>
          <Icon name={expandIcon} />
          <span style={{ writingMode: "vertical-rl", fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 13, letterSpacing: ".2em" }}>资源</span>
          <span style={{ fontSize: 10, color: "var(--color-neutral-600)" }}>{pool.length}</span>
        </button>
      ) : (
        <>
          <div style={{ padding: "var(--space-3) var(--space-3) 0" }}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: "var(--space-2)" }}>
              <h6 style={{ margin: 0, flex: 1 }}>资源</h6>
              <button className="btn btn-ghost btn-icon" onClick={toggle} title="收起资源面板" style={{ width: 26, height: 26 }}><Icon name={collapseIcon} /></button>
            </div>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: "var(--space-2)" }}>
              {tabs.map((t) => {
                const on = t.id === tabId;
                return <button key={t.id} onClick={() => setTab(t.id)} style={{ padding: "4px 10px", borderRadius: 5, font: "inherit", fontSize: 12, cursor: "pointer", border: `1px ${t.bs} ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent)" : "transparent", color: on ? "var(--color-bg)" : "var(--color-text)" }}>{t.name}</button>;
              })}
            </div>
            <div style={{ display: "flex", gap: 2, borderBottom: "1px solid var(--color-divider)" }}>
              {(["all", "image", "video", "audio"] as const).map((k) => {
                const on = typeF === k;
                return <button key={k} onClick={() => setTypeF(k)} style={{ padding: "6px 8px", font: "inherit", fontSize: 12, cursor: "pointer", border: 0, borderBottom: `2px solid ${on ? "var(--color-accent)" : "transparent"}`, background: "none", color: on ? "var(--color-accent-800)" : "var(--color-neutral-700)", marginBottom: -1 }}>{{ all: "全部", image: "图片", video: "视频", audio: "音频" }[k]}</button>;
              })}
            </div>
          </div>
          <div style={{ padding: "var(--space-2) var(--space-3)", fontSize: 11, lineHeight: 1.4, color: "var(--color-accent-700)", display: "flex", alignItems: "flex-start", gap: 6 }}>
            <Icon name="info" size={13} /><span>{HINT[cur?.mode ?? "text"]}{tabId === "other" ? "。此处资源将被片段直接引用，不关联整包" : ""}</span>
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: "var(--space-1) var(--space-3) var(--space-3)" }}>
            {!shown.length && <div style={{ padding: "24px 4px", fontSize: 12, color: "var(--color-neutral-600)", textAlign: "center" }}>{tabId === "other" ? "没有未关联的资源" : "该资源包暂无此类资源"}</div>}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(76px,1fr))", gap: 6 }}>
              {shown.map((r) => (
                <div key={r.id} className="hov-dim" onClick={() => onPick(r)} title={r.name} style={{ cursor: "pointer" }}>
                  <Thumb res={r} size="panel" used={used.includes(r.id)}>
                    <button onClick={(e) => { e.stopPropagation(); open({ kind: "preview", resId: r.id }); }} title="预览" style={{ position: "absolute", right: 2, top: 2, width: 20, height: 20, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", border: 0, background: "var(--color-bg)", color: "var(--color-text)", cursor: "pointer" }}><Icon name="eye" size={13} /></button>
                  </Thumb>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
