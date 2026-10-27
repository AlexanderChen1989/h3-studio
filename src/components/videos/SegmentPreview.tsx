"use client";
import { useEffect, useRef, useState } from "react";
import { MODEL_LABEL } from "@/lib/labels";
import type { ActiveJob, Segment, Video } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { Corners } from "../ui/Dialog";
import { Icon, Spinner } from "../ui/Icon";
import { LIVE } from "../ui/live";
import { latestOnly, liveLabels, outputLabel, previewResumeAt, segStatus, staleReason, TONE_VISUAL } from "../vm";

/** `job`: the segment's generation executing (or first in line); `queued`: how many more of its generations wait behind it. */
export function SegmentPreview({ seg, video, index, job, queued = 0, submitting, onCancel, onCancelQueued, onRetry }: { seg: Segment; video: Video; index: number; job?: ActiveJob; queued?: number; submitting?: boolean; onCancel: () => void; onCancelQueued?: () => void; onRetry: () => void }) {
  const vis = TONE_VISUAL[segStatus(seg).tone];
  const target = outputLabel(video);
  const stale = staleReason(seg, video, index);
  const progress = Math.round(job?.progress ?? 0);
  const pos = job?.queuePos ?? null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)", minWidth: 0 }}>
      {/* A fixed 16:9 stage (design): portrait / square takes are letterboxed instead of growing the preview. */}
      <div className="blueprint" style={{ aspectRatio: "16/9", background: seg.status === "done" ? "#000" : vis.bg, color: vis.fg, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 13, borderStyle: vis.bs, overflow: "hidden" }}>
        <Corners />
        {seg.status === "done" && seg.outputFile && (
          <video key={seg.outputFile} src={fileUrl(seg.outputFile)!} poster={fileUrl(seg.thumb) ?? undefined} controls style={{ width: "100%", height: "100%", objectFit: "contain" }} />
        )}
        {seg.status === "running" && (
          <>
            <button className="btn btn-secondary" onClick={onCancel} style={{ position: "absolute", left: 10, top: 10, zIndex: 2, fontSize: 12, padding: "4px 10px", minHeight: 28 }}><Icon name="stop" size={12} />{queued ? "终止当前" : "终止生成"}</button>
            {progress === 0 ? (
              <>
                <Spinner size={28} />
                {pos !== null && pos > 0 && <span>ComfyUI 排队中 · 第 {pos} 位</span>}
                <span>等待首帧…</span>
              </>
            ) : (
              <LiveView seg={seg} job={job} progress={progress} />
            )}
          </>
        )}
        {seg.status === "draft" && (<><Icon name="film" /><span>{seg.stopped ? "已终止" : "尚未生成"}</span></>)}
        {seg.status === "failed" && (
          <>
            <Icon name="x" />
            <span style={{ maxWidth: "86%", textAlign: "center", wordBreak: "break-word" }}>生成失败：{seg.error ?? "未知错误"}</span>
            <button className="btn btn-secondary" onClick={onRetry} disabled={submitting} style={{ fontSize: 12 }}>{submitting ? "提交中…" : "重试"}</button>
          </>
        )}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--color-neutral-600)" }}>
        <span>{seg.status === "done" && seg.genDims ? seg.genDims : target} · {seg.durationSec}s</span>
        <span>{MODEL_LABEL[seg.model]}</span>
      </div>
      {seg.status === "running" && queued > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 7, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)", fontSize: 12, lineHeight: 1.45 }}>
          <span style={{ flex: 1 }}>还有 {queued} 个生成在排队，完成的每一个都会存入历史片段，最后完成的用于拼接。</span>
          {onCancelQueued && <button className="btn btn-secondary" onClick={onCancelQueued} style={{ flex: "none", fontSize: 12, padding: "2px 8px", minHeight: 26 }}>取消排队</button>}
        </div>
      )}
      {seg.status === "done" && seg.error && (
        <div style={{ padding: "10px 12px", borderRadius: 7, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)", fontSize: 12, lineHeight: 1.45, wordBreak: "break-word" }}>
          上次重新生成失败：{seg.error}。当前仍是上一版结果，可继续预览和导出。
        </div>
      )}
      {stale && (
        <div style={{ padding: "10px 12px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, lineHeight: 1.45 }}>
          {stale === "dims"
            ? `该片段按 ${seg.genDims} 生成，与视频全局设置 ${target} 不一致，需重新生成后才能导出。`
            : "该片段的 Motion / Refine 设置与视频全局设置不一致，需重新生成后才能导出。"}
        </div>
      )}
    </div>
  );
}

/** Design v8 LIVE view: the sampler's latest preview (TAEH3 frames), LIVE badge, step / frame / time bar. */
function LiveView({ seg, job, progress }: { seg: Segment; job?: ActiveJob; progress: number }) {
  const p = job?.preview;
  const src = p && job ? `/api/jobs/${job.id}/preview?at=${p.at}` : null;
  const l = liveLabels(progress, seg.durationSec, p);
  return (
    <>
      <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: LIVE.stage, color: LIVE.text, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {src && p?.mime.startsWith("video/") && <LiveClip src={src} />}
        {src && !p?.mime.startsWith("video/") && <img src={src} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />}
        {!src && (
          <>
            <div style={{ position: "absolute", left: "18%", right: "18%", top: "20%", bottom: "28%", background: LIVE.block, filter: l.blur, opacity: l.opacity, transition: "filter .35s,opacity .35s" }} />
            <div style={{ position: "relative", transform: "scale(2.2)", filter: l.blur, opacity: l.opacity, transition: "filter .35s" }}><Icon name="film" /></div>
          </>
        )}
      </div>
      <span style={{ position: "absolute", right: 10, top: 10, zIndex: 2, display: "flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 6, background: LIVE.bar, color: "#fff", fontSize: 11, fontWeight: 700, letterSpacing: ".06em" }}>
        <span style={{ width: 7, height: 7, borderRadius: "50%", background: LIVE.dot }} />LIVE · {progress}%
      </span>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 2, display: "flex", flexDirection: "column", gap: 6, padding: "8px 12px 10px", background: LIVE.bar, color: "#fff", fontSize: 11 }}>
        <div style={{ display: "flex", gap: 10 }}><span>{l.step}</span><span>{l.frame}</span><span style={{ marginLeft: "auto" }}>{l.time}</span></div>
        <span style={{ height: 2, background: "color-mix(in srgb,#fff 35%,transparent)", position: "relative" }}>
          <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${progress}%`, background: LIVE.dot }} />
        </span>
      </div>
    </>
  );
}

/**
 * Each step sends the whole take; the newer clip resumes where the last one was playing instead of from 0:00.
 * Clips are fetched whole into blob URLs: the preview endpoint serves no byte ranges, so a streamed clip could
 * not seek, and the old clip keeps playing until the new one is ready. One download at a time (latestOnly): on a
 * slow link a step's clip can take longer than the step.
 */
export function LiveClip({ src }: { src: string }) {
  const last = useRef<{ t: number; at: number } | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const queue = useRef<ReturnType<typeof latestOnly<Blob>> | null>(null);
  useEffect(() => {
    const q = latestOnly((s: string) => fetch(s).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))), (b) => setUrl(URL.createObjectURL(b)));
    queue.current = q;
    return () => { q.stop(); queue.current = null; };
  }, []);
  useEffect(() => { queue.current?.want(src); }, [src]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (!url) return null;
  return (
    <video
      src={url} autoPlay loop muted playsInline style={{ width: "100%", height: "100%", objectFit: "contain" }}
      // A new src resets the playhead to 0 (with a timeupdate) before its metadata loads: keep the old position.
      onTimeUpdate={(e) => { if (e.currentTarget.readyState >= 1) last.current = { t: e.currentTarget.currentTime, at: performance.now() }; }}
      onLoadedMetadata={(e) => { e.currentTarget.currentTime = previewResumeAt(last.current, performance.now(), e.currentTarget.duration); }}
    />
  );
}
