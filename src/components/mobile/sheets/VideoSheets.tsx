"use client";
import { clock } from "@/lib/dims";
import type { ExportRun } from "@/lib/types";
import { api } from "../../api";
import { MIcon } from "../MIcon";
import { exportRows, segView, videoSegs } from "../mvm";
import { useM } from "../shell";
import { DANGER, SheetHead, useQueue } from "../ui";

/** An action list (design mo): title, a line, and rows; a disabled row is dimmed. */
export function ActionList({ title, sub, items }: { title: string; sub: string; items: { label: string; icon: string; on: () => void; danger?: boolean; disabled?: boolean }[] }) {
  return (
    <>
      <div style={{ flex: "none", padding: "4px 16px 10px", display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontWeight: 800, fontSize: 17 }}>{title}</span>
        <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{sub}</span>
      </div>
      <div style={{ flex: "none", margin: "0 16px 8px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)", overflow: "hidden" }}>
        {items.map((a, i) => (
          <button key={a.icon} onClick={a.on} disabled={a.disabled}
            style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 54, padding: "0 16px", border: 0, borderTop: i ? "1px solid var(--color-divider)" : 0, background: "none", font: "inherit", fontSize: 16, color: a.danger ? DANGER : "var(--color-text)", textAlign: "left", cursor: "pointer", opacity: a.disabled ? 0.4 : 1 }}>
            <MIcon name={a.icon} size={20} />{a.label}
          </button>
        ))}
      </div>
    </>
  );
}

/** 视频操作 (design vmore): 导出拼接, 后处理, 输出设置, 关联资源包, 删除视频 (two taps; 撤销 for 4.5 s, closure 10). */
export function VideoMoreSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const video = m.state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const segs = videoSegs(m.state.segments, videoId);
  const running = segs.filter((s, i) => ["running", "queued"].includes(segView(s, video, i, m.state.jobs).k)).length;
  const del = () => m.armOr("delvid", () => {
    m.deferDelete({ id: videoId, url: `/api/videos/${videoId}`, text: `已删除「${video.name}」${running ? ` · ${running} 个生成将终止` : ""}` });
    m.go("/mobile");
  });
  return (
    <ActionList title={video.name} sub={`${segs.length} 个片段`} items={[
      { label: "导出拼接", icon: "download", on: () => m.openSheet({ k: "export", videoId }) },
      { label: "后处理 · SeedVR2 超分", icon: "sparkle", on: () => m.openSheet({ k: "post", videoId }) },
      { label: "输出设置", icon: "sliders", on: () => m.openSheet({ k: "spec", videoId }) },
      { label: "关联资源包", icon: "pkg", on: () => m.openSheet({ k: "link", videoId }) },
      { label: m.arm === "delvid" ? (running ? `${running} 个片段生成中 · 再点一次全部终止并删除` : "再点一次确认删除") : "删除视频", icon: "trash", danger: true, on: del },
    ]} />
  );
}

/** 关联资源包 (design lk): linked packs come first in the material picker; any pack's materials can still be used. */
export function LinkSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const queue = useQueue();
  const video = m.state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  // Quick taps queue up against the newest packIds (m.latest), so a second tap does not undo the first.
  const toggle = (packId: string) => queue(async () => {
    const ids = m.latest().videos.find((v) => v.id === videoId)?.packIds;
    if (ids) await m.run(api.patch(`/api/videos/${videoId}`, { packIds: ids.includes(packId) ? ids.filter((x) => x !== packId) : [...ids, packId] }));
  });
  return (
    <>
      <SheetHead title="关联资源包" sub="关联的资源包排在素材面板前面；未关联的素材也能直接引用" onClose={m.closeSheet} done />
      <div className="m-scroll" style={{ margin: "0 16px 8px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)" }}>
        {m.state.packs.map((p, i) => {
          const on = video.packIds.includes(p.id);
          const n = m.state.resources.filter((r) => r.packId === p.id).length;
          return (
            <button key={p.id} role="checkbox" aria-checked={on} onClick={() => toggle(p.id)} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 60, padding: "8px 14px", border: 0, borderTop: i ? "1px solid var(--color-divider)" : 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
              <span style={{ flex: "none", width: 24, height: 24, boxSizing: "border-box", borderRadius: 7, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-neutral-400)"}`, background: on ? "var(--color-accent)" : "transparent", color: "var(--color-surface)", display: "flex", alignItems: "center", justifyContent: "center" }}>{on && <MIcon name="check" size={15} w={2.4} />}</span>
              <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>{p.name}</span>
                <span style={{ fontSize: 12, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{n} 个素材{p.description ? ` · ${p.description}` : ""}</span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** 导出拼接 (design ex): every finished take that still matches the video, in order; the rest are listed as skipped. */
export function ExportSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const video = m.state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const x = exportRows(video, m.state.segments);
  const running = m.state.exports.some((e) => e.videoId === videoId && e.status === "running");
  const start = async () => {
    m.closeSheet();
    const out = await m.run(api.post<{ export: ExportRun }>(`/api/videos/${videoId}/export`, { segmentIds: x.chosen.map((s) => s.id), transition: "none" }));
    if (out) m.toast("导出已开始", { label: "查看", fn: () => m.go("/mobile/tasks") });
  };
  const box: React.CSSProperties = { display: "flex", gap: 6, padding: "9px 12px", borderRadius: 10, fontSize: 12, lineHeight: 1.5 };
  return (
    <>
      <SheetHead title="导出拼接" sub={`${video.ratio} · ${video.res} · 共 ${x.chosen.length} 个片段`} onClose={m.closeSheet} />
      <div style={{ flex: "none", margin: "0 16px 10px", display: "flex", gap: 2, height: 8, borderRadius: 4, overflow: "hidden", background: x.chosen.length ? "transparent" : "var(--color-neutral-200)" }}>
        {x.chosen.map((s) => <span key={s.id} style={{ flex: s.durationSec, background: "var(--color-accent)" }} />)}
      </div>
      <div className="m-scroll" style={{ margin: "0 16px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)" }}>
        {x.rows.map((r, i) => (
          <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 46, padding: "0 14px", borderTop: i ? "1px solid var(--color-divider)" : 0, opacity: r.ok ? 1 : 0.55 }}>
            <span style={{ flex: "none", display: "flex", color: r.warn ? DANGER : r.ok ? "var(--color-accent)" : "var(--color-neutral-500)" }}><MIcon name={r.warn ? "warn" : r.ok ? "check" : "x"} size={16} w={2} /></span>
            <span style={{ fontWeight: 800, fontSize: 13, color: "var(--color-accent-700)" }}>{r.idx}</span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
            <span style={{ flex: "none", fontSize: 12, color: "var(--color-neutral-600)" }}>{r.note}</span>
          </div>
        ))}
      </div>
      <div style={{ flex: "none", padding: "12px 16px 6px", display: "flex", flexDirection: "column", gap: 8 }}>
        {x.skippedStale > 0 && (
          <div style={{ ...box, background: `color-mix(in srgb,${DANGER} 9%,transparent)`, color: DANGER }}>
            <span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="warn" size={13} /></span>
            {x.skippedStale} 个片段在生成后改过设置（Motion 衔接或分辨率），旧成片不能拼接，重新生成后再导出。
          </div>
        )}
        {x.blocked && <div style={{ ...box, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)" }}>{x.blocked}</div>}
        <button className="btn btn-primary" onClick={() => void start()} disabled={!!x.blocked || running} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}>
          <MIcon name="download" size={18} />{running ? "正在导出…" : `开始导出 · ${clock(x.totalSec)}`}
        </button>
        <span style={{ fontSize: 12, textAlign: "center", color: "var(--color-neutral-600)" }}>不加转场；需要淡入淡出或闪白，请在电脑端导出</span>
      </div>
    </>
  );
}
