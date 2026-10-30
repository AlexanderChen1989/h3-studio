"use client";
import { api } from "../api";
import { OwnerTag } from "../Owner";
import { useWb } from "../ctx";
import { Corners } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { PrimaryButton } from "../ui/PrimaryButton";
import { STRIP_BG, videoCard } from "../mobile/mvm";
import { videoSummary } from "../vm";
import type { Segment, Video } from "@/lib/types";

export function VideosView() {
  const { state, go, run } = useWb();
  const newVideo = async () => {
    const out = await run(api.post<{ video: Video; segment: Segment }>("/api/videos"));
    if (out) go({ v: "video", id: out.video.id, seg: out.segment.id });
  };
  return (
    <div style={{ flex: 1, overflow: "auto", padding: "var(--space-8)" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: "var(--space-4)", marginBottom: "var(--space-6)", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h6 style={{ color: "var(--color-accent-700)" }}>Videos</h6>
            <h2 style={{ margin: 0 }}>视频</h2>
            <p className="text-muted" style={{ margin: "4px 0 0", fontSize: 14 }}>视频由片段组成；关联资源包或直接引用任意资源，片段由 MiniMax H3 经 ComfyUI 生成。</p>
          </div>
          <PrimaryButton onClick={newVideo}><Icon name="plus" />新建视频</PrimaryButton>
        </div>
        {state.videos.length === 0 && (
          <div style={{ padding: "80px 0", display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--space-3)", color: "var(--color-neutral-600)" }}>
            <Icon name="film" size={28} /><span>还没有视频</span>
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: "var(--space-6)" }}>
          {state.videos.map((v) => {
            const segs = state.segments.filter((s) => s.videoId === v.id);
            return (
              <div key={v.id} className="card blueprint hov-tint" onClick={() => go({ v: "video", id: v.id, seg: segs[0]?.id })} style={{ cursor: "pointer", gap: "var(--space-3)" }}>
                <Corners />
                <div style={{ display: "flex", gap: 3, height: 64 }}>
                  {/* As on the phone (design 2026-10-31): solid rounded blocks; the generating one carries its progress. */}
                  {(segs.length ? videoCard(v, state.segments, state.jobs, state.packs).strip : [{ k: "draft" as const, progress: 0 }]).map((x, i) => (
                    <div key={i} style={{ flex: 1, position: "relative", overflow: "hidden", borderRadius: 6, background: STRIP_BG[x.k] }}>
                      <span style={{ position: "absolute", left: 0, bottom: 0, height: 3, width: `${x.progress}%`, background: "var(--color-accent)" }} />
                    </div>
                  ))}
                </div>
                <div>
                  <div className="card-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>{v.name}<OwnerTag ownerId={v.ownerId} /></div>
                  <div className="card-meta" style={{ marginTop: 4 }}>{videoSummary(segs)} · {v.ratio} {v.res}</div>
                </div>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                  {v.packIds.map((pid) => <span key={pid} className="tag tag-neutral">{state.packs.find((p) => p.id === pid)?.name}</span>)}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
