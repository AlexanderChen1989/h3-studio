"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { clock } from "@/lib/dims";
import type { ResourceType } from "@/lib/types";
import { api } from "../api";
import { MIcon, Spin } from "./MIcon";
import { useM } from "./shell";
import { Badge, DANGER, Missing, ResThumb, TopBar, TYPE_VIS, useDraft } from "./ui";

const FILTERS: ["all" | ResourceType, string][] = [["all", "全部"], ["image", "图片"], ["video", "视频"], ["audio", "音频"], ["voice", "音色"]];
const baseName = (n: string) => n.replace(/\.[^.]+$/, "");

/** 资源包 (design isPack): name and description, the videos using it, a type filter and the grid; 上传; the banner back to a segment. */
export function PackScreen() {
  const { id } = useParams<{ id: string }>();
  const m = useM();
  const { state } = m;
  const pack = state.packs.find((p) => p.id === id);
  const [filter, setFilter] = useState<"all" | ResourceType>("all");
  const name = useDraft(pack?.name ?? "", (v) => m.run(api.patch(`/api/packs/${id}`, { name: v.trim() || pack?.name || "资源包" })), null);
  const desc = useDraft(pack?.description ?? "", (v) => m.run(api.patch(`/api/packs/${id}`, { description: v.trim() })));
  // ?type=voice (from 选择音色 → 资源包) picks the filter; ?res= (a toast or 任务) opens that material. Read once.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("type");
    if (t === "image" || t === "video" || t === "audio" || t === "voice") setFilter(t);
    const res = q.get("res");
    if (q.toString()) window.history.replaceState(window.history.state, "", window.location.pathname);
    if (res) m.openSheet({ k: "preview", resId: res });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pack) return <Missing back="资源包" onBack={() => m.go("/mobile/packs")} text="资源包不存在或已删除" />;
  const all = state.resources.filter((r) => r.packId === pack.id && !m.hidden.has(r.id));
  const list = all.filter((r) => filter === "all" || r.type === filter);
  const videos = state.videos.filter((v) => v.packIds.includes(pack.id));
  const rt = m.returnTo;
  return (
    <>
      <TopBar back="资源包" onBack={() => m.go("/mobile/packs")}
        right={<button className="m-link" onClick={() => m.openSheet({ k: "upload", packId: pack.id })} style={{ display: "flex", alignItems: "center", gap: 6, height: 44, padding: "0 12px", fontSize: 15, fontWeight: 700 }}><MIcon name="upload" size={18} />上传</button>} />
      <div className="m-scroll" style={{ padding: "14px 16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <input className="m-field" aria-label="资源包名称" value={name.value} onChange={(e) => name.set(e.target.value)} onFocus={name.onFocus} onBlur={name.onBlur}
            style={{ width: "100%", marginLeft: -8, padding: "2px 8px", fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 24, lineHeight: 1.25, background: "transparent", borderColor: "transparent", borderRadius: 8 }} />
          <textarea className="m-field" aria-label="资源包说明" rows={1} value={desc.value} onChange={(e) => desc.set(e.target.value)} onFocus={desc.onFocus} onBlur={desc.onBlur} placeholder="写一句说明（可选）"
            style={{ width: "100%", marginLeft: -8, padding: "2px 8px", fontSize: 13, lineHeight: 1.5, color: "var(--color-neutral-700)", background: "transparent", borderColor: "transparent", resize: "none", fieldSizing: "content" } as React.CSSProperties} />
          <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{videos.length ? `关联视频 · ${videos.map((v) => v.name).join("、")}` : "暂未关联视频"}</span>
        </div>
        {rt && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 6px 6px 12px", borderRadius: 10, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 13, lineHeight: 1.45 }}>
            <span style={{ flex: 1, minWidth: 0 }}>正在为 <b>{rt.segLabel}</b> 的 {rt.at} {rt.label} 选音色，录好或补好描述后返回选用。</span>
            <button onClick={() => { m.setReturnTo(null); m.go(`/mobile/v/${rt.videoId}/s/${rt.segId}?voice=${rt.resId}`); }} style={{ flex: "none", height: 36, padding: "0 12px", borderRadius: 8, border: 0, background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-accent-800)", cursor: "pointer" }}>返回片段</button>
            <button onClick={() => m.setReturnTo(null)} aria-label="不再提示" style={{ flex: "none", width: 36, height: 36, padding: 0, border: 0, background: "none", color: "var(--color-accent-800)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="x" size={13} w={2} /></button>
          </div>
        )}
        <div className="m-hscroll">
          {FILTERS.map(([k, l]) => (
            <button key={k} className="m-chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}<span style={{ fontWeight: 500, opacity: 0.7 }}>{k === "all" ? all.length : all.filter((r) => r.type === k).length}</span></button>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
          {list.map((r) => (
            <button key={r.id} onClick={() => r.status === "ready" && m.openSheet({ k: "preview", resId: r.id })} style={{ display: "flex", flexDirection: "column", gap: 4, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", minWidth: 0, cursor: "pointer" }}>
              <ResThumb r={r} icon={24} style={{ width: "100%", aspectRatio: "1", borderRadius: 10 }}>
                <Badge text={r.durationSec ? clock(r.durationSec) : TYPE_VIS[r.type].label} />
                {r.type === "voice" && !r.description.trim() && <span title="缺音色描述" style={{ position: "absolute", right: 5, top: 5, width: 9, height: 9, borderRadius: "50%", background: DANGER }} />}
                {r.status !== "ready" && <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, background: "color-mix(in srgb,var(--color-bg) 82%,transparent)", color: r.status === "failed" ? DANGER : "var(--color-accent-700)", fontSize: 11, fontWeight: 700 }}>{r.status === "failed" ? <><MIcon name="warn" size={16} />生成失败</> : <><Spin size={16} />生成中</>}</div>}
              </ResThumb>
              <span style={{ fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{baseName(r.name)}</span>
            </button>
          ))}
        </div>
        {!list.length && <div style={{ padding: "24px 0", textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>{all.length ? "没有这类素材" : "还没有素材，点右上角「上传」"}</div>}
      </div>
    </>
  );
}
