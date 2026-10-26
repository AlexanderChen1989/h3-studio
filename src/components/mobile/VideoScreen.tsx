"use client";
import { useParams } from "next/navigation";
import { clock, isPresetRes } from "@/lib/dims";
import { MODE_LABEL } from "@/lib/labels";
import { featureOn } from "@/lib/recipes";
import type { Segment } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../api";
import { outputLabel, segIndex } from "../vm";
import { MIcon } from "./MIcon";
import { segStale, segView, videoCard, videoSegs } from "./mvm";
import { useM } from "./shell";
import { chipStyle, Empty, Missing, SEG_VIS, TopBar, useDraft, useOnce } from "./ui";

/** 视频详情 (design isVideo): name, output (opens 输出设置), linked packs, progress, the segment cards and 新片段. */
export function VideoScreen() {
  const { id } = useParams<{ id: string }>();
  const m = useM();
  const { state } = m;
  const video = m.hidden.has(id) ? undefined : state.videos.find((v) => v.id === id);
  // Closure 10: a name cleared to nothing comes back as 未命名视频.
  const adding = useOnce();
  const name = useDraft(video?.name ?? "", (v) => m.run(api.patch(`/api/videos/${id}`, { name: v.trim() || "未命名视频" })), null);
  if (!video) return <Missing back="视频" onBack={() => m.go("/mobile")} text="视频不存在或已删除" />;
  const segs = videoSegs(state.segments, video.id).filter((s) => !m.hidden.has(s.id));
  const card = videoCard(video, segs, state.jobs, state.packs);
  const linked = video.packIds.map((p) => state.packs.find((x) => x.id === p)?.name).filter(Boolean);
  const addSeg = async () => {
    const out = await m.run(api.post<{ segment: Segment }>(`/api/videos/${video.id}/segments`));
    if (out) m.go(`/mobile/v/${video.id}/s/${out.segment.id}`);
  };
  return (
    <>
      <TopBar back="视频" onBack={() => m.go("/mobile")} right={<>
        <button className="m-link" onClick={() => m.openSheet({ k: "export", videoId: video.id })} style={{ display: "flex", alignItems: "center", gap: 6, height: 44, padding: "0 8px", fontSize: 15, fontWeight: 700 }}><MIcon name="download" size={18} />导出</button>
        <button className="m-link" onClick={() => m.openSheet({ k: "videoMore", videoId: video.id })} aria-label="视频操作" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}><MIcon name="more" size={22} w={2.2} /></button>
      </>} />
      <div className="m-scroll" style={{ padding: "14px 16px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input className="m-field" aria-label="视频名称" placeholder="视频名称" value={name.value} onChange={(e) => name.set(e.target.value)} onFocus={name.onFocus} onBlur={name.onBlur}
            style={{ width: "100%", marginLeft: -8, padding: "2px 8px", fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 24, lineHeight: 1.25, background: "transparent", borderColor: "transparent", borderRadius: 8 }} />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button onClick={() => m.openSheet({ k: "spec", videoId: video.id })} title="修改输出规格"
              style={{ display: "flex", alignItems: "center", gap: 4, height: 28, padding: "0 8px 0 10px", borderRadius: 7, border: 0, background: "var(--color-neutral-200)", font: "inherit", fontSize: 12, fontWeight: 600, color: "var(--color-neutral-800)", cursor: "pointer" }}>
              {video.ratio} · {isPresetRes(video.res) ? video.res : `自定义 ${video.res}`} · {outputLabel(video)}{video.refine.on ? " · Refine" : ""}
              <span style={{ display: "flex", color: "var(--color-neutral-600)" }}><MIcon name="fwd" size={12} /></span>
            </button>
            <button onClick={() => m.openSheet({ k: "link", videoId: video.id })} title="管理关联资源包"
              style={{ display: "flex", alignItems: "center", gap: 5, height: 28, padding: "0 10px", borderRadius: 7, border: 0, background: "var(--color-accent-100)", font: "inherit", fontSize: 12, fontWeight: 700, color: "var(--color-accent-800)", maxWidth: "100%", minWidth: 0, overflow: "hidden", cursor: "pointer" }}>
              <MIcon name="pkg" size={12} /><span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{linked.length ? `资源包 ${linked.length} · ${linked.join("、")}` : "关联资源包"}</span>
            </button>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--color-neutral-700)" }}>
            <span style={{ flex: 1 }}>{card.total} 个片段 · 总时长 {clock(card.totalSec)}</span>
            <span style={{ fontWeight: 700, color: "var(--color-accent-700)" }}>完成 {card.done}/{card.total}</span>
          </div>
          <div style={{ display: "flex", gap: 2, height: 4, borderRadius: 2, overflow: "hidden" }}>
            {card.strip.map((x, i) => <span key={i} style={{ flex: x.sec, background: SEG_VIS[x.k].strip }} />)}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {segs.map((s, i) => {
            const v = segView(s, video, i, state.jobs, { takes: state.takes, rewriteOn: featureOn(state.config, "rewrite"), rwStale: segStale(s, state).length > 0 });
            const vis = SEG_VIS[v.k];
            const thumb = fileUrl(s.thumb);
            const voices = s.mode === "ref" ? Object.keys(s.refVoice).length : 0;
            return (
              <button key={s.id} className="m-card" onClick={() => m.go(`/mobile/v/${video.id}/s/${s.id}`)} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 76, padding: 10, borderRadius: 12 }}>
                <div style={{ position: "relative", flex: "none", width: 100, aspectRatio: "16/9", borderRadius: 7, background: vis.thBg, color: vis.thFg, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                  {thumb ? <img src={thumb} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /> : <MIcon name={vis.icon} size={18} />}
                  <span style={{ position: "absolute", right: 4, bottom: 4, fontSize: 10, fontWeight: 700, padding: "0 4px", borderRadius: 3, background: "color-mix(in srgb,var(--color-neutral-900) 70%,transparent)", color: "var(--color-bg)" }}>{s.durationSec}s</span>
                  {v.k === "running" && <span style={{ position: "absolute", left: 0, bottom: 0, height: 3, width: `${v.progress}%`, background: "var(--color-accent)" }} />}
                </div>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "baseline", minWidth: 0 }}>
                    <span style={{ fontWeight: 800, fontSize: 14, color: "var(--color-accent-700)" }}>{segIndex(i)}</span>
                    <span style={{ fontSize: 15, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--color-neutral-600)", whiteSpace: "nowrap" }}>
                    <MIcon name={s.mode} size={13} /><span>{MODE_LABEL[s.mode]}</span>
                    {voices > 0 && <span style={{ display: "flex", alignItems: "center", gap: 3 }}>· <MIcon name="mic" size={12} />{voices} 个音色</span>}
                  </div>
                  <span style={chipStyle(vis.chipBg, vis.chipFg)}>{v.label}</span>
                </div>
                <span style={{ color: "var(--color-neutral-500)" }}><MIcon name="fwd" size={18} /></span>
              </button>
            );
          })}
          {!segs.length && <Empty text="还没有片段" />}
          <button onClick={() => void adding.once(addSeg)} disabled={adding.busy} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 52, borderRadius: 12, border: "1.5px dashed var(--color-neutral-400)", background: "none", font: "inherit", fontSize: 15, fontWeight: 700, color: "var(--color-accent-700)", cursor: "pointer" }}><MIcon name="plus" size={16} />新片段</button>
        </div>
      </div>
    </>
  );
}
