"use client";
import { useState } from "react";
import type { Resource, Subject } from "@/lib/types";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { EditableText } from "../ui/EditableText";
import { Icon, Spinner } from "../ui/Icon";
import { Thumb } from "../ui/Thumb";
import { subjectUsage } from "../vm";

/** 全局主体 · {video} (design v15): video-wide character / prop references and their identity notes. */
export function SubjectsDialog({ videoId }: { videoId: string }) {
  const { state, close, run, toast } = useWb();
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const list = state.subjects.filter((j) => j.videoId === videoId).sort((a, b) => a.position - b.position);
  const segs = state.segments.filter((s) => s.videoId === videoId);
  const res = (id: string) => state.resources.find((r) => r.id === id);
  const pool = state.resources.filter((r) => r.type === "image" && r.status === "ready");
  const model = state.settings.rwModel || state.settings.models[0]?.name || "Vision";
  const add = (r: Resource) => {
    if (list.some((j) => j.resId === r.id)) return toast("该图片已是主体");
    void run(api.post(`/api/videos/${videoId}/subjects`, { resId: r.id }), `已添加主体：${r.name}`);
  };
  const patch = (id: string, p: Partial<Pick<Subject, "name" | "description">>) => run(api.patch(`/api/subjects/${id}`, p));
  const describe = async (j: Subject) => {
    setBusy((b) => ({ ...b, [j.id]: true }));
    await run(api.post(`/api/subjects/${j.id}/describe`, {}), `已生成「${j.name}」的身份描述`);
    setBusy((b) => ({ ...b, [j.id]: false }));
  };
  return (
    <Dialog width={760} onClose={close} style={{ maxHeight: "92vh", overflow: "auto" }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>全局主体 · {video.name}</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.5, color: "var(--color-neutral-700)", marginTop: -6 }}>
        主体在整个视频内共享。引用模式的片段勾选后，主体图片按勾选顺序作为 Picture 1、2… 插在片段素材之前；AI 改写时写入 subject_definitions（&lt;Subject N&gt; — 名称 + 身份要点），保证跨片段一致。
      </div>
      {list.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {list.map((j, i) => {
            const r = res(j.resId);
            const b = !!busy[j.id];
            return (
              <div key={j.id} style={{ display: "grid", gridTemplateColumns: "84px minmax(0,1fr) auto", gap: 12, padding: 10, borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {r ? <Thumb res={r} size="pick" bare style={{ borderRadius: 6 }} /> : <div style={{ aspectRatio: "1", borderRadius: 6, background: "var(--color-neutral-200)" }} />}
                  <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".04em", color: "var(--color-accent-700)", textAlign: "center" }}>SUBJECT {i + 1}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                  <EditableText key={`${j.id}-n`} value={j.name} emptyFallback={j.name} onCommit={(name) => patch(j.id, { name })} placeholder="主体名称，如 Rabbit / 阿离" className="input"
                    style={{ fontWeight: 600, minHeight: 32, padding: "4px 8px" }} />
                  <div style={{ position: "relative" }}>
                    <EditableText key={`${j.id}-d`} multiline value={j.description} delayMs={700} onCommit={(description) => patch(j.id, { description })} placeholder="身份保留要点：轮廓、比例、配色、标志特征…" className="input"
                      style={{ minHeight: 54, fontSize: 12, width: "100%" }} />
                    {b && (
                      <div style={{ position: "absolute", inset: 0, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 82%,transparent)", fontSize: 12, color: "var(--color-accent-700)" }}>
                        <Spinner size={14} />{model} 识图中…
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 11, color: "var(--color-neutral-600)", flex: 1, minWidth: 0 }}>{r?.name ?? "资源已删除"} · {subjectUsage(j.id, segs)}</span>
                    <button className="btn btn-secondary" onClick={() => void describe(j)} disabled={b} title="由视觉模型分析主体图片，生成身份保留要点（会覆盖当前描述）" style={{ fontSize: 12, padding: "3px 9px", minHeight: 26 }}>
                      <Icon name="sparkle" size={13} />{b ? "识图中…" : j.description ? "AI 重新描述" : "AI 识图生成描述"}
                    </button>
                  </div>
                </div>
                <button className="btn btn-ghost btn-icon" onClick={() => void run(api.del(`/api/subjects/${j.id}`), `已删除主体 ${j.name}`)} title="删除主体（同时从各片段移除）"><Icon name="trash" /></button>
              </div>
            );
          })}
        </div>
      )}
      <div className="field"><label>从资源添加主体 · 仅图片</label>
        {!pool.length && <div style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>还没有可用的图片，先上传或用 AI 生成图片</div>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(68px,1fr))", gap: 6, maxHeight: 164, overflow: "auto", padding: 2 }}>
          {pool.map((r) => {
            const added = list.some((j) => j.resId === r.id);
            return (
              <button key={r.id} onClick={() => add(r)} title={r.name} style={{ position: "relative", padding: 0, border: 0, borderRadius: 6, background: "none", cursor: "pointer" }}>
                <Thumb res={r} size="pick" used={added} bare style={{ borderRadius: 6 }}>
                  {added && <span style={{ position: "absolute", right: 3, top: 3, width: 16, height: 16, borderRadius: "50%", background: "var(--color-accent)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="check" size={11} /></span>}
                </Thumb>
              </button>
            );
          })}
        </div>
      </div>
      <div className="dialog-actions"><button className="btn btn-primary" onClick={close}>完成</button></div>
    </Dialog>
  );
}
