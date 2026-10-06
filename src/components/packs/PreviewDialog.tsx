"use client";
import { useEffect, useState } from "react";
import { clock } from "@/lib/dims";
import { TYPE_LABEL } from "@/lib/labels";
import type { ActiveJob, ResourceType } from "@/lib/types";
import { downloadUrl, fileUrl } from "@/lib/urls";
import { api } from "../api";
import { useWb } from "../ctx";
import { AudioBars } from "../ui/AudioBars";
import { copyText } from "../ui/clipboard";
import { EditableText } from "../ui/EditableText";
import { Dialog } from "../ui/Dialog";
import { Icon, Spinner } from "../ui/Icon";
import { TYPE_VISUAL } from "../ui/Thumb";
import { useAudio } from "../ui/useAudio";
import { previewFacts, pseudoBars, resourceLive, resourceUsage, segRefs } from "../vm";

const KV_LABEL: React.CSSProperties = { fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--color-neutral-600)" };
/** Long free text scrolls inside its own box (about 8 lines) instead of stretching the dialog. */
const KV_SCROLL: React.CSSProperties = { maxHeight: 168, overflowY: "auto", overscrollBehavior: "contain", padding: "6px 8px", background: "var(--color-neutral-100)", border: "1px solid var(--color-divider)" };

export function PreviewDialog({ resId }: { resId: string }) {
  const { state, view, close, run, pickResource } = useWb();
  const audio = useAudio();
  const r = state.resources.find((x) => x.id === resId);
  if (!r) return null;
  const pack = state.packs.find((p) => p.id === r.packId);
  const usedIn = resourceUsage(r.id, state.videos, state.segments, state.subjects);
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
            {r.status === "generating" && <LiveView type={r.type} job={job} />}
          </div>
        </div>
        <div style={{ flex: "1 1 240px", display: "flex", flexDirection: "column", gap: "var(--space-3)", minWidth: 0 }}>
          {previewFacts(r, pack?.name ?? "—").map((k) => (
            <div key={k.k} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={KV_LABEL}>{k.k}</span>
              <div style={{ position: "relative" }}>
                <span style={{ display: "block", fontSize: 13, wordBreak: "break-word", whiteSpace: "pre-wrap", ...(k.scroll ? KV_SCROLL : null), ...(k.copy ? { paddingRight: 34 } : null) }}>{k.v}</span>
                {k.copy && <CopyButton text={k.v} what={k.k} />}
              </div>
            </div>
          ))}
          {r.type === "image" && r.status === "ready" && <ImageDescription id={r.id} text={r.description} />}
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

/** Copies a fact (the prompt) and shows a check for a moment; a failed copy is reported with a toast. */
function CopyButton({ text, what }: { text: string; what: string }) {
  const { toast } = useWb();
  const [done, setDone] = useState(false);
  const copy = async () => {
    if (!(await copyText(text))) return toast(`复制${what}失败`);
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <button className="btn btn-ghost btn-icon" onClick={copy} title={done ? "已复制" : `复制${what}`} aria-label={`复制${what}`} style={{ position: "absolute", top: 3, right: 3, width: 28, height: 28, minHeight: 0 }}>
      <Icon name={done ? "check" : "copy"} size={15} />
    </button>
  );
}

/** Design v10: ComfyUI's per-step preview while the resource generates (waiting state until sampling starts). */
function LiveView({ type, job }: { type: ResourceType; job?: ActiveJob }) {
  const progress = Math.round(job?.progress ?? 0);
  const p = job?.preview;
  const src = p && job ? `/api/jobs/${job.id}/preview?at=${p.at}` : null;
  const l = resourceLive(progress, p);
  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "var(--color-accent-900)", color: "var(--color-accent-200)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      {l.wait && <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, fontSize: 13 }}><Spinner size={28} /><span>等待 ComfyUI 返回预览…</span></div>}
      {!l.wait && (
        <>
          {src && <img src={src} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />}
          {!src && (
            <>
              <div style={{ position: "absolute", left: "14%", right: "14%", top: "12%", bottom: "22%", background: "var(--color-accent-700)", filter: l.blur, opacity: l.opacity, transition: "filter .35s,opacity .35s" }} />
              <div style={{ position: "relative", filter: l.blur, opacity: l.opacity, transition: "filter .35s" }}><Icon name={type} size={56} /></div>
            </>
          )}
          <span style={{ position: "absolute", right: 10, top: 10, display: "flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 6, background: "color-mix(in srgb,var(--color-neutral-900) 70%,transparent)", color: "#fff", fontSize: 11, fontWeight: 700, letterSpacing: ".06em" }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--color-accent-300)" }} />LIVE · ComfyUI 预览
          </span>
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", flexDirection: "column", gap: 6, padding: "8px 12px 10px", background: "color-mix(in srgb,var(--color-neutral-900) 72%,transparent)", color: "#fff", fontSize: 11 }}>
            <div style={{ display: "flex", gap: 10 }}><span>{l.step}</span><span style={{ marginLeft: "auto" }}>{progress}%</span></div>
            <span style={{ height: 2, background: "color-mix(in srgb,#fff 35%,transparent)", position: "relative" }}>
              <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${progress}%`, background: "var(--color-accent-300)" }} />
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/** 图片描述 · 作为全局主体时复用 (design v16): editable; AI uses what the box says as requirements. */
function ImageDescription({ id, text }: { id: string; text: string }) {
  const { state, run, describing, describeRes } = useWb();
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  const busy = !!describing[id];
  const model = state.settings.rwModel || state.settings.models[0]?.name || "Vision";
  const has = !!draft.trim();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ ...KV_LABEL, flex: 1 }}>图片描述 · 作为全局主体时复用</span>
        <button className="btn btn-ghost" onClick={() => void describeRes(id, draft)} disabled={busy}
          title={has ? "以输入框内容作为要求，结合图片重新生成描述（覆盖当前内容）" : "输入框为空：直接基于图片生成描述"} style={{ fontSize: 12, padding: "2px 8px", minHeight: 26 }}>
          <Icon name="sparkle" size={13} />{busy ? "识图中…" : has ? "AI 参考输入重新描述" : "AI 识图生成描述"}
        </button>
      </div>
      <div style={{ position: "relative" }}>
        <EditableText key={id} multiline value={text} delayMs={700} onDraft={setDraft} onCommit={(description) => run(api.patch(`/api/resources/${id}`, { description }))}
          placeholder="身份保留要点：轮廓、比例、配色、标志特征…" className="input" style={{ minHeight: 72, fontSize: 12, width: "100%" }} />
        {busy && (
          <div style={{ position: "absolute", inset: 0, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 82%,transparent)", fontSize: 12, color: "var(--color-accent-700)" }}>
            <Spinner size={14} />{model} {has ? "参考输入内容 + 识图中…" : "识图中…"}
          </div>
        )}
      </div>
    </div>
  );
}
