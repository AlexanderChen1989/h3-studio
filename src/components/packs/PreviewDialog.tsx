"use client";
import { clock } from "@/lib/dims";
import { TYPE_LABEL } from "@/lib/labels";
import { downloadUrl, fileUrl } from "@/lib/urls";
import { api } from "../api";
import { useWb } from "../ctx";
import { AudioBars } from "../ui/AudioBars";
import { Dialog } from "../ui/Dialog";
import { Icon, Spinner } from "../ui/Icon";
import { TYPE_VISUAL } from "../ui/Thumb";
import { useAudio } from "../ui/useAudio";
import { previewFacts, pseudoBars, resourceUsage, segRefs } from "../vm";

const KV_LABEL: React.CSSProperties = { fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--color-neutral-600)" };
/** Long free text scrolls inside its own box (about 8 lines) instead of stretching the dialog. */
const KV_SCROLL: React.CSSProperties = { maxHeight: 168, overflowY: "auto", overscrollBehavior: "contain", padding: "6px 8px", background: "var(--color-neutral-100)", border: "1px solid var(--color-divider)" };

export function PreviewDialog({ resId }: { resId: string }) {
  const { state, view, close, run, pickResource } = useWb();
  const audio = useAudio();
  const r = state.resources.find((x) => x.id === resId);
  if (!r) return null;
  const pack = state.packs.find((p) => p.id === r.packId);
  const usedIn = resourceUsage(r.id, state.videos, state.segments);
  const job = state.jobs.find((j) => j.targetId === r.id);
  const cur = view.v === "video" ? (state.segments.find((s) => s.id === view.seg && s.videoId === view.id) ?? state.segments.find((s) => s.videoId === view.id)) : undefined;
  const canAdd = !!pickResource && !!cur && r.status === "ready" && (cur.mode === "ref" || (cur.mode === "frames" && r.type === "image")) && !segRefs(cur).includes(r.id);
  const vis = TYPE_VISUAL[r.type];
  const remove = async () => {
    if (!confirm(usedIn.length ? `「${r.name}」被 ${usedIn.length} 个片段引用，删除后将从这些片段中移除。确定删除？` : `删除「${r.name}」？`)) return;
    audio.stop();
    if (await run(api.del(`/api/resources/${r.id}`), `已删除 ${r.name}`)) close();
  };
  return (
    <Dialog width={960} onClose={() => { audio.stop(); close(); }} style={{ maxHeight: "92vh", overflow: "auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
        <span className="tag tag-accent">{TYPE_LABEL[r.type]}</span>
        <span className="dialog-title" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
        <button className="btn btn-ghost btn-icon" onClick={() => { audio.stop(); close(); }}><Icon name="x" /></button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-6)" }}>
        <div style={{ flex: "2 1 420px", minWidth: 0 }}>
          <div style={{ position: "relative", aspectRatio: "16/9", background: r.type === "image" && r.file ? "var(--color-neutral-100)" : vis.bg, color: vis.fg, display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid var(--color-divider)", overflow: "hidden" }}>
            {r.status === "ready" && r.type === "image" && r.file && <img src={fileUrl(r.file)!} alt={r.name} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />}
            {r.status === "ready" && r.type === "video" && r.file && <video src={fileUrl(r.file)!} poster={fileUrl(r.thumb) ?? undefined} controls style={{ width: "100%", height: "100%", background: "#000" }} />}
            {r.status === "ready" && r.type === "audio" && (
              <div style={{ display: "flex", alignItems: "center", gap: 14, width: "84%" }}>
                <button className="btn btn-secondary btn-icon" onClick={() => audio.toggle(r.id, fileUrl(r.file))} style={{ flex: "none", background: "var(--color-bg)" }}><Icon name={audio.playingId === r.id ? "pause" : "play"} /></button>
                <AudioBars peaks={pseudoBars(r.id, 48)} progress={audio.playingId === r.id ? audio.progress : 0} height={96} gap={3} />
                <span style={{ fontSize: 12 }}>{r.durationSec ? clock(r.durationSec) : ""}</span>
              </div>
            )}
            {r.status !== "ready" && <Icon name={r.status === "failed" ? "x" : r.type} size={56} />}
            {r.status === "generating" && (
              <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-bg) 85%,transparent)", color: "var(--color-accent-700)" }}>
                <Spinner size={28} /><span>ComfyUI 生成中 · {Math.round(job?.progress ?? 0)}%</span>
              </div>
            )}
          </div>
        </div>
        <div style={{ flex: "1 1 240px", display: "flex", flexDirection: "column", gap: "var(--space-3)", minWidth: 0 }}>
          {previewFacts(r, pack?.name ?? "—").map((k) => (
            <div key={k.k} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={KV_LABEL}>{k.k}</span>
              <span style={{ fontSize: 13, wordBreak: "break-word", whiteSpace: "pre-wrap", ...(k.scroll ? KV_SCROLL : null) }}>{k.v}</span>
            </div>
          ))}
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={KV_LABEL}>被引用于</span>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {usedIn.map((u) => <span key={u} className="tag tag-accent">{u}</span>)}
              {!usedIn.length && <span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>尚未被任何片段引用</span>}
            </div>
          </div>
        </div>
      </div>
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={remove} style={{ marginRight: "auto", color: "var(--color-neutral-700)" }}><Icon name="trash" />删除</button>
        {r.file && r.status === "ready" && <a className="btn btn-secondary" href={downloadUrl(r.file, r.name)}><Icon name="download" />下载</a>}
        {canAdd && <button className="btn btn-primary" onClick={() => { pickResource!(r.id); close(); }}><Icon name="plus" />加入当前片段</button>}
      </div>
    </Dialog>
  );
}
