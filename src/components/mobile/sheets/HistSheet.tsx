"use client";
import { useState } from "react";
import type { Segment } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../../api";
import { segIndex } from "../../vm";
import { MIcon } from "../MIcon";
import { videoSegs } from "../mvm";
import { useM } from "../shell";
import { chipStyle, DANGER, SheetHead } from "../ui";
import { takeRows } from "../video-vm";

/**
 * 历史版本 (design 17, hs): every generation and upscale of the segment, newest first; 用于拼接 picks the take used
 * for export. A take plays in place of its thumbnail.
 */
export function HistSheet({ segId }: { segId: string }) {
  const m = useM();
  const { state } = m;
  const [playing, setPlaying] = useState<string | null>(null);
  const seg = state.segments.find((s) => s.id === segId);
  const video = seg && state.videos.find((v) => v.id === seg.videoId);
  if (!seg || !video) return null;
  const index = videoSegs(state.segments, video.id).findIndex((s) => s.id === segId);
  const rows = takeRows(seg, video, index, state.takes);
  const pick = async (id: string, label: string) => {
    if (await m.run(api.post<{ segment: Segment }>(`/api/segments/${segId}/take`, { takeId: id }))) m.toast(`${label} 已设为拼接版本`);
  };
  return (
    <>
      <SheetHead title="历史版本" sub={`${segIndex(index)} ${seg.name} · 选择导出拼接用的版本`} onClose={m.closeSheet} done />
      <div className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
        {rows.map((h) => (
          <div key={h.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: 10, borderRadius: 12, border: `1.5px solid ${h.on ? "var(--color-accent)" : "transparent"}`, background: h.on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
            <div style={{ position: "relative", flex: "none", width: 96, aspectRatio: "16/9", borderRadius: 8, overflow: "hidden", background: "var(--color-accent-800)", color: "var(--color-accent-200)" }}>
              {playing === h.id ? (
                <video src={fileUrl(h.file)!} autoPlay controls playsInline onEnded={() => setPlaying(null)} style={{ width: "100%", height: "100%", objectFit: "contain", background: "#000" }} />
              ) : (
                <button onClick={() => setPlaying(h.id)} aria-label={`播放 ${h.label}`} style={{ position: "absolute", inset: 0, padding: 0, border: 0, background: "none", color: "inherit", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                  {h.thumb && <img src={fileUrl(h.thumb)!} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />}
                  <span style={{ position: "relative", display: "flex", padding: 6, borderRadius: "50%", background: "color-mix(in srgb,#000 35%,transparent)", color: "#fff" }}><MIcon name="play" size={16} /></span>
                </button>
              )}
              {playing !== h.id && <span style={{ position: "absolute", left: 5, top: 5, fontSize: 11, fontWeight: 800, padding: "0 5px", borderRadius: 4, background: "var(--color-surface)", color: "var(--color-accent-800)" }}>{h.label}</span>}
            </div>
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                {h.on && <span style={chipStyle("var(--color-accent)", "var(--color-surface)")}>拼接使用</span>}
                {h.latest && <span style={chipStyle("var(--color-neutral-200)", "var(--color-neutral-800)")}>最新</span>}
                {h.bad && <span style={chipStyle(`color-mix(in srgb,${DANGER} 12%,transparent)`, DANGER)}>与当前设置不一致</span>}
              </div>
              <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{h.meta}</span>
              <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{h.sub}</span>
              {h.workflow && (
                <span style={{ fontSize: 11, color: "var(--color-neutral-600)", overflowWrap: "anywhere" }}>
                  工作流 · {h.workflow}
                  {h.graphUrl && <a href={h.graphUrl} style={{ marginLeft: 6, fontWeight: 700, color: "var(--color-accent-700)" }}>JSON</a>}
                </span>
              )}
            </div>
            {!h.on && <button onClick={() => void pick(h.id, h.label)} style={{ flex: "none", height: 40, padding: "0 10px", borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-accent-700)", cursor: "pointer" }}>用于拼接</button>}
          </div>
        ))}
        {!rows.length && <div style={{ padding: "24px 0", textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>还没有生成过</div>}
        <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)", padding: "4px 2px 0" }}>每次生成或超分都会新增一个版本并自动设为拼接使用；旧版本保留，可随时切回。</span>
      </div>
    </>
  );
}
