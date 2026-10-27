"use client";
import { useState } from "react";
import { MODE_LABEL, MODEL_LABEL } from "@/lib/labels";
import { fileUrl, takeWorkflowUrl } from "@/lib/urls";
import { api } from "../api";
import { useWb } from "../ctx";
import { CopyButton } from "../ui/CopyButton";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { segIndex, segPosIndex, takeHistory, takeMeta, takeSentPrompt, takeTime, type TakeRow } from "../vm";

const TAG_SM: React.CSSProperties = { fontSize: 10, padding: "0 6px" };

/** 历史片段 (design v11): every take of a segment; pick the one export uses, or open one to watch it. */
export function HistoryDialog({ segId }: { segId: string }) {
  const { state, close, run } = useWb();
  const [viewId, setViewId] = useState<string | null>(null);
  const seg = state.segments.find((s) => s.id === segId);
  if (!seg) return null;
  const segs = state.segments.filter((s) => s.videoId === seg.videoId).sort((a, b) => a.position - b.position);
  const segLabel = `${segIndex(segPosIndex(segs, seg))} ${seg.name}`;
  const h = takeHistory(state.takes.filter((t) => t.segmentId === seg.id), seg);
  const pick = (takeId: string) => run(api.post(`/api/segments/${seg.id}/take`, { takeId }));
  const view = h.rows.find((r) => r.take.id === viewId);
  return (
    <>
      <Dialog width={760} onClose={view ? () => setViewId(null) : close} style={{ maxHeight: "88vh", padding: 0, gap: 0, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "14px 18px", borderBottom: "1px solid var(--color-divider)" }}>
          <span className="dialog-title" style={{ flex: 1 }}>历史片段 · {segLabel}</span>
          <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
        </div>
        <div style={{ padding: "10px 18px", fontSize: 12, color: "var(--color-neutral-700)", borderBottom: "1px solid var(--color-divider)" }}>
          选择一个版本用于导出拼接。每次生成新版本后会自动选中最新版本，点击缩略图可查看。
        </div>
        <div style={{ flex: "1 1 auto", minHeight: 0, overflow: "auto", padding: "12px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
          {h.rows.map((r) => <Row key={r.take.id} r={r} onView={() => setViewId(r.take.id)} onPick={() => void pick(r.take.id)} />)}
          {!h.rows.length && <span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>还没有生成过版本</span>}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", padding: "12px 18px", borderTop: "1px solid var(--color-divider)" }}>
          <button className="btn btn-primary" onClick={close}>完成</button>
        </div>
      </Dialog>
      {view && <TakeView segLabel={segLabel} r={view} onBack={() => setViewId(null)} onPick={() => void pick(view.take.id)} />}
    </>
  );
}

function Row({ r, onView, onPick }: { r: TakeRow; onView: () => void; onPick: () => void }) {
  const t = r.take;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 8, borderRadius: 8, border: `1px solid ${r.picked ? "var(--color-accent)" : "var(--color-divider)"}`, background: r.picked ? "var(--color-accent-100)" : "var(--color-surface)" }}>
      <button onClick={onView} title={`查看 ${r.label}`} style={{ position: "relative", flex: "none", width: 136, aspectRatio: "16/9", border: 0, borderRadius: 6, padding: 0, overflow: "hidden", background: "var(--color-accent-800)", color: "var(--color-accent-200)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
        {t.thumb && <img src={fileUrl(t.thumb)!} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />}
        <span style={{ position: "relative", width: 30, height: 30, border: "1px solid currentColor", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "color-mix(in srgb,var(--color-neutral-900) 45%,transparent)" }}><Icon name="play" size={14} /></span>
        <span style={{ position: "absolute", right: 5, bottom: 4, fontSize: 10, textShadow: "0 1px 2px rgba(0,0,0,.6)" }}>{t.durationSec}s</span>
      </button>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 700, fontSize: 15 }}>{r.label}</span>
          {r.latest && <span className="tag tag-neutral" style={TAG_SM}>最新</span>}
          {r.picked && <span className="tag tag-accent" style={TAG_SM}>拼接使用</span>}
          {r.post && <span className="tag tag-outline" style={TAG_SM}>{r.post}</span>}
          <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{takeTime(t.createdAt)}</span>
        </div>
        <span title={t.prompt} style={{ fontSize: 12, color: "var(--color-neutral-800)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.prompt}</span>
        <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{takeMeta(t)}</span>
        {t.workflowName && <span title={t.recipe ?? undefined} style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>工作流 · {t.workflowName}</span>}
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap", padding: "0 6px" }}>
        <input type="radio" checked={r.picked} onChange={onPick} style={{ width: 16, height: 16, accentColor: "var(--color-accent)" }} />用于拼接
      </label>
    </div>
  );
}

function TakeView({ segLabel, r, onBack, onPick }: { segLabel: string; r: TakeRow; onBack: () => void; onPick: () => void }) {
  const t = r.take;
  const sent = takeSentPrompt(t);
  const graph = takeWorkflowUrl(t);
  return (
    <Dialog width={880} onClose={onBack} z={56} style={{ maxHeight: "92vh", overflow: "auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className="dialog-title" style={{ flex: 1 }}>{segLabel} · {r.label}</span>
        {r.picked && <span className="tag tag-accent">拼接使用</span>}
        <button className="btn btn-ghost btn-icon" onClick={onBack}><Icon name="x" /></button>
      </div>
      {/* A fixed stage sized to the window: portrait or square takes are letterboxed instead of growing the dialog. */}
      <div style={{ position: "relative", flex: "none", height: "min(52vh, 495px)", background: "#000" }}>
        <video key={t.id} src={fileUrl(t.file)!} poster={fileUrl(t.thumb) ?? undefined} controls autoPlay style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
        <span style={{ maxHeight: 84, overflowY: "auto", overscrollBehavior: "contain", color: "var(--color-neutral-800)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{t.prompt}</span>
        <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{[takeTime(t.createdAt), MODE_LABEL[t.mode], MODEL_LABEL[t.model], t.genDims].filter(Boolean).join(" · ")}</span>
      </div>
      {t.workflowName && (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2, fontSize: 12 }}>
            <span style={{ color: "var(--color-neutral-600)" }}>工作流</span>
            <span style={{ color: "var(--color-neutral-800)" }}>{t.workflowName}</span>
            {t.recipe && <span style={{ color: "var(--color-neutral-600)" }}>{t.recipe}</span>}
          </div>
          {graph && <a className="btn btn-secondary" href={graph} title="ComfyUI API 格式，可直接拖进 ComfyUI"><Icon name="download" />工作流 JSON</a>}
        </div>
      )}
      {sent && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>实际发送给 ComfyUI 的提示词</span>
          <div style={{ position: "relative" }}>
            <span style={{ display: "block", maxHeight: 120, overflowY: "auto", overscrollBehavior: "contain", padding: "6px 34px 6px 8px", fontSize: 12, background: "var(--color-neutral-100)", border: "1px solid var(--color-divider)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{sent}</span>
            <CopyButton text={sent} what="实际发送的提示词" />
          </div>
        </div>
      )}
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={onBack}>返回列表</button>
        {!r.picked && <button className="btn btn-primary" onClick={onPick}>设为拼接版本</button>}
      </div>
    </Dialog>
  );
}
