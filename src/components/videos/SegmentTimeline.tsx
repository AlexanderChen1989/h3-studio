"use client";
import { clock } from "@/lib/dims";
import { MODE_LABEL } from "@/lib/labels";
import type { ActiveJob, Segment } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { Icon, Spinner } from "../ui/Icon";
import { editorLayout, segIndex, segmentJobs, segStatus, TONE_VISUAL } from "../vm";

type L = ReturnType<typeof editorLayout>;
type Props = { L: L; segs: Segment[]; curId?: string; jobs: ActiveJob[]; collapsed: boolean; toggle: () => void; onSelect: (id: string) => void; onAdd: () => void };

export function SegmentTimeline({ L, segs, curId, jobs, collapsed, toggle, onSelect, onAdd }: Props) {
  const toggleIcon = ({ A: collapsed ? "up" : "down", B: "back", C: collapsed ? "down" : "up" } as const)[L.label];
  const total = segs.reduce((a, s) => a + s.durationSec, 0);
  return (
    <section style={{ gridArea: "tl", display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0, border: "0 solid var(--color-divider)", borderWidth: L.tlBw }}>
      {L.tlRail && (
        <button className="hov-tint" onClick={toggle} title="展开片段" style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--space-3)", padding: "var(--space-3) 0", border: 0, background: "none", font: "inherit", color: "var(--color-neutral-700)", cursor: "pointer" }}>
          <Icon name="fwd" />
          <span style={{ writingMode: "vertical-rl", fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 13, letterSpacing: ".2em" }}>片段</span>
          <span style={{ fontSize: 10, color: "var(--color-neutral-600)" }}>{segs.length}</span>
        </button>
      )}
      {!L.tlRail && (
        // Design v14: the whole header row collapses / expands the list; 新片段 keeps its own click.
        <div className="hov-tint" role="button" aria-expanded={!collapsed} onClick={toggle} title={collapsed ? "展开片段" : "收起片段"}
          style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-2) var(--space-3)", cursor: "pointer", userSelect: "none" }}>
          <span className="btn btn-ghost btn-icon" style={{ width: 26, height: 26, marginLeft: -6 }}><Icon name={toggleIcon} /></span>
          <h6 style={{ margin: 0 }}>片段</h6>
          <span style={{ fontSize: 12, color: "var(--color-neutral-600)", flex: 1 }}>{segs.length} 个 · {clock(total)}</span>
          <button className="btn btn-ghost" onClick={(e) => { e.stopPropagation(); onAdd(); }} style={{ fontSize: 12 }}><Icon name="plus" size={14} />新片段</button>
        </div>
      )}
      {!collapsed && (
        <div style={{ display: "flex", flexDirection: L.tlDir, flexWrap: L.tlWrap, gap: "var(--space-2)", overflowX: L.tlOX, overflowY: L.tlOY, maxHeight: L.tlMaxH, flex: 1, minHeight: 0, padding: "var(--space-1) var(--space-3) var(--space-3)" }}>
          {segs.map((s, i) => {
            const st = segStatus(s);
            const vis = TONE_VISUAL[st.tone];
            const sel = s.id === curId;
            const [job, ...queued] = segmentJobs(jobs, s.id);
            const progress = Math.round(job?.progress ?? 0);
            return (
              <button key={s.id} className="hov-tint" onClick={() => onSelect(s.id)} style={{ flex: "none", width: L.cardW, display: "flex", flexDirection: L.cardDir, gap: 8, padding: 8, borderRadius: 8, textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer", background: sel ? "color-mix(in srgb,var(--color-accent) 8%,transparent)" : "transparent", border: `1px solid ${sel ? "var(--color-accent)" : "var(--color-divider)"}`, boxShadow: sel ? "inset 0 0 0 1px var(--color-accent)" : "none" }}>
                <div style={{ position: "relative", flex: "none", width: L.thumbW, aspectRatio: "16/9", background: vis.bg, color: vis.fg, border: `1px ${vis.bs} var(--color-neutral-400)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, gap: 4, overflow: "hidden" }}>
                  {s.thumb && s.status !== "running" && <img className="thumb-img" src={fileUrl(s.thumb)!} alt="" style={{ opacity: s.status === "done" ? 0.85 : 0.5 }} />}
                  <span style={{ position: "relative", display: "flex", alignItems: "center", gap: 4 }}>
                    {s.status === "done" ? <Icon name="play" /> : s.status === "running" ? <Spinner size={14} /> : s.status === "failed" ? <Icon name="x" /> : <Icon name={s.mode} />}
                    {s.status === "running" && <span>{progress}%{queued.length ? ` +${queued.length}` : ""}</span>}
                  </span>
                  {s.status === "running" && <span style={{ position: "absolute", left: 0, bottom: 0, height: 2, width: `${progress}%`, background: "var(--color-accent)" }} />}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "baseline", minWidth: 0 }}>
                    <span style={{ fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 14, color: "var(--color-accent-700)" }}>{segIndex(i)}</span>
                    <span style={{ fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: "var(--color-neutral-700)" }}><Icon name={s.mode} size={12} />{MODE_LABEL[s.mode]} · {s.durationSec}s</div>
                  <span className={st.tagClass} style={{ alignSelf: "flex-start", padding: "1px 6px", fontSize: 10 }}>{st.label}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
