"use client";
import { useState } from "react";
import type { Resource, Subject } from "@/lib/types";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { EditableText } from "../ui/EditableText";
import { Icon, Spinner } from "../ui/Icon";
import { Thumb } from "../ui/Thumb";
import { subjectDescState, subjectUsage } from "../vm";

/** 全局主体 · {video} (design v15): video-wide character / prop references and their identity notes. */
export function SubjectsDialog({ videoId }: { videoId: string }) {
  const { state, close, run, toast } = useWb();
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  /** What each description box says right now (may be ahead of the saved text while typing). */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const list = state.subjects.filter((j) => j.videoId === videoId).sort((a, b) => a.position - b.position);
  const segs = state.segments.filter((s) => s.videoId === videoId);
  const res = (id: string) => state.resources.find((r) => r.id === id);
  const pool = state.resources.filter((r) => r.type === "image" && r.status === "ready");
  const model = state.settings.rwModel || state.settings.models[0]?.name || "Vision";
  const add = (r: Resource) => {
    if (list.some((j) => j.resId === r.id)) return toast("该图片已是主体");
    void run(api.post(`/api/videos/${videoId}/subjects`, { resId: r.id }), `已添加主体 @${list.length + 1} · 所有引用片段自动使用`);
  };
  const patch = (id: string, p: Pick<Subject, "description">, ok?: string) => run(api.patch(`/api/subjects/${id}`, p), ok);
  const textOf = (j: Subject) => drafts[j.id] ?? j.description;
  const describe = async (j: Subject) => {
    setBusy((b) => ({ ...b, [j.id]: true }));
    const out = await run(api.post(`/api/subjects/${j.id}/describe`, { hint: textOf(j) }), "已生成本视频专用描述");
    if (out) setDrafts(({ [j.id]: _, ...rest }) => rest);
    setBusy((b) => ({ ...b, [j.id]: false }));
  };
  return (
    <Dialog width={760} onClose={close} style={{ maxHeight: "92vh", overflow: "auto" }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>全局主体 · {video.name}</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.5, color: "var(--color-neutral-700)", marginTop: -6 }}>
        主体在整个视频内共享，添加后所有引用模式片段自动使用，按此列表顺序固定为 @1、@2…（Picture 1、2…），插在片段素材之前；增删会同步重排各片段提示词编号；AI 改写时写入 subject_definitions（&lt;Subject N&gt; + 图片描述）。描述添加时从资源包复制，在此修改或重新生成只影响本视频，保证跨片段一致。
      </div>
      {list.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {list.map((j, i) => {
            const r = res(j.resId);
            const b = !!busy[j.id];
            const cur = textOf(j);
            const st = subjectDescState({ description: cur }, r);
            return (
              <div key={j.id} style={{ display: "grid", gridTemplateColumns: "84px minmax(0,1fr) auto", gap: 12, padding: 10, borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {r ? <Thumb res={r} size="pick" bare style={{ borderRadius: 6 }} /> : <div style={{ aspectRatio: "1", borderRadius: 6, background: "var(--color-neutral-200)" }} />}
                  <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".04em", color: "var(--color-accent-700)", textAlign: "center" }}>SUBJECT {i + 1}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                  <span title={r?.name} style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r?.name ?? "资源已删除"}</span>
                  <div style={{ position: "relative" }}>
                    <EditableText key={`${j.id}-d`} multiline value={j.description} delayMs={700} onDraft={(v) => setDrafts((d) => ({ ...d, [j.id]: v }))} onCommit={(description) => patch(j.id, { description })} placeholder="身份保留要点：轮廓、比例、配色、标志特征…" className="input"
                      style={{ minHeight: 54, fontSize: 12, width: "100%" }} />
                    {b && (
                      <div style={{ position: "absolute", inset: 0, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 82%,transparent)", fontSize: 12, color: "var(--color-accent-700)" }}>
                        <Spinner size={14} />{model} {cur.trim() ? "参考输入内容 + 识图中…" : "识图中…"}
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 11, color: "var(--color-neutral-600)", flex: 1, minWidth: 0 }}>{subjectUsage(i, segs)} · {st.label}</span>
                    {st.custom && (
                      <button className="btn btn-ghost" disabled={b} title="用资源包中该图片的描述覆盖" style={{ fontSize: 12, padding: "3px 8px", minHeight: 26 }}
                        onClick={() => { setDrafts(({ [j.id]: _, ...rest }) => rest); void patch(j.id, { description: r?.description ?? "" }, r?.description ? "已恢复资源自带描述" : "资源暂无描述，已清空"); }}>恢复资源描述</button>
                    )}
                    <button className="btn btn-secondary" onClick={() => void describe(j)} disabled={b}
                      title={`${cur.trim() ? "以输入框内容作为要求，结合图片重新生成" : "输入框为空：直接基于图片生成"}（仅本视频使用，不改资源包）`} style={{ fontSize: 12, padding: "3px 9px", minHeight: 26 }}>
                      <Icon name="sparkle" size={13} />{b ? "识图中…" : cur.trim() ? "AI 参考输入重新描述" : "AI 识图生成描述"}
                    </button>
                  </div>
                </div>
                <button className="btn btn-ghost btn-icon" onClick={() => void run(api.del(`/api/subjects/${j.id}`), "已移除主体 · 引用片段编号已重排")} title="删除主体（同时从各片段移除）"><Icon name="trash" /></button>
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
