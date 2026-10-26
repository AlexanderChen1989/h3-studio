"use client";
import type { Video } from "@/lib/types";
import { api } from "../api";
import { MIcon, Spin } from "./MIcon";
import { videoCard } from "./mvm";
import { useM } from "./shell";
import { Empty, PageTitle, SEG_VIS, useOnce } from "./ui";

/** 视频 (design 视频列表): a card per video — its segments' states as a strip, totals, linked packs, what is generating. */
export function VideosScreen() {
  const m = useM();
  const { state } = m;
  const videos = state.videos.filter((v) => !m.hidden.has(v.id)).sort((a, b) => b.createdAt - a.createdAt);
  const segs = state.segments.filter((s) => !m.hidden.has(s.id));
  const creating = useOnce();
  const newVideo = async () => {
    const out = await m.run(api.post<{ video: Video }>("/api/videos"));
    if (out) m.go(`/mobile/v/${out.video.id}`);
  };
  return (
    <>
      <PageTitle title="视频" sub={`${state.me?.name ?? ""} · 本月视频剩余 ${m.quota.remaining} 秒`}
        right={<button className="btn btn-primary" onClick={() => void creating.once(newVideo)} disabled={creating.busy} aria-label="新建视频" style={{ width: 44, height: 44, padding: 0, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center" }}><MIcon name="plus" size={20} /></button>} />
      <div className="m-scroll" style={{ padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        {videos.map((v) => {
          const c = videoCard(v, segs, state.jobs, state.packs);
          return (
            <button key={v.id} className="m-card" onClick={() => m.go(`/mobile/v/${v.id}`)} style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14 }}>
              {c.total ? (
                <div style={{ display: "flex", gap: 3, height: 40 }}>
                  {c.strip.map((x, i) => (
                    <span key={i} style={{ flex: 1, borderRadius: 4, background: SEG_VIS[x.k].strip, position: "relative", overflow: "hidden" }}>
                      <span style={{ position: "absolute", left: 0, bottom: 0, height: 3, width: `${x.progress}%`, background: "var(--color-accent)" }} />
                    </span>
                  ))}
                </div>
              ) : <div style={{ height: 40, borderRadius: 6, border: "1.5px dashed var(--color-neutral-300)" }} />}
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.name}</span>
                <span style={{ color: "var(--color-neutral-500)" }}><MIcon name="fwd" size={18} /></span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 13, color: "var(--color-neutral-600)" }}>
                <span>{c.summary}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}><MIcon name="pkg" size={12} /><span style={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.packs}</span></span>
              </div>
              {c.generating > 0 && (
                <span style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 6, padding: "3px 9px", borderRadius: 6, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, fontWeight: 700 }}><Spin size={13} />{c.generating} 个片段生成中</span>
              )}
            </button>
          );
        })}
        {!videos.length && <Empty text="还没有视频，点右上角「+」新建" dashed />}
      </div>
    </>
  );
}
