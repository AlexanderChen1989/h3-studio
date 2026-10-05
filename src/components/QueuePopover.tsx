"use client";
import { api } from "./api";
import { useWb } from "./ctx";
import { Icon } from "./ui/Icon";
import { queueTasks } from "./vm";

export function QueuePopover({ onClose }: { onClose: () => void }) {
  const { state, run } = useWb();
  const tasks = queueTasks(state.jobs);
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
      <div style={{ position: "absolute", right: "var(--space-6)", top: 52, zIndex: 41, width: "min(420px,calc(100vw - 32px))", maxHeight: "min(520px,80vh)", display: "flex", flexDirection: "column", background: "var(--color-surface)", borderRadius: 10, boxShadow: "var(--shadow-lg)", border: "1px solid var(--color-divider)", whiteSpace: "normal" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 14px", borderBottom: "1px solid var(--color-divider)" }}>
          <span style={{ fontWeight: 700, fontSize: 15, flex: 1 }}>ComfyUI 任务队列</span>
          {tasks.length > 0 && (
            <button className="btn btn-ghost" onClick={() => run(api.post("/api/queue/cancel", { all: true }), `已终止全部 ${tasks.length} 个任务并清空 ComfyUI 队列`)} style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>
              <Icon name="stop" size={12} />全部终止
            </button>
          )}
        </div>
        {tasks.length === 0 && <div style={{ padding: "28px 14px", textAlign: "center", fontSize: 13, color: "var(--color-neutral-600)" }}>队列为空，没有正在执行的任务</div>}
        <div style={{ overflow: "auto", display: "flex", flexDirection: "column" }}>
          {tasks.map((t) => (
            <div key={t.jobId} style={{ display: "flex", flexDirection: "column", gap: 6, padding: "10px 14px", borderBottom: "1px solid var(--color-divider)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className={t.stateClass} style={{ fontSize: 10, padding: "1px 6px", flex: "none" }}>{t.stateLabel}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.name}</span>
                <button className="hov-stop" onClick={() => run(api.post("/api/queue/cancel", { jobId: t.jobId }), "已向 ComfyUI 发送终止请求")} title="终止此任务" style={{ flex: "none", display: "flex", alignItems: "center", gap: 4, padding: "3px 8px", borderRadius: 5, border: "1px solid var(--color-divider)", background: "var(--color-surface)", color: "var(--color-neutral-800)", font: "inherit", fontSize: 12, cursor: "pointer" }}>
                  <Icon name="stop" size={12} />终止
                </button>
              </div>
              <div style={{ display: "flex", gap: 8, fontSize: 11, color: "var(--color-neutral-600)" }}>
                <span>{t.kind} · {t.where}</span>
                <span style={{ marginLeft: "auto" }}>{t.wf} · {t.pid}</span>
              </div>
              {t.isHead && (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ flex: 1, height: 4, borderRadius: 2, background: "var(--color-accent-200)", position: "relative", overflow: "hidden" }}>
                    <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${t.progress}%`, background: "var(--color-accent)" }} />
                  </span>
                  <span style={{ fontSize: 11, color: "var(--color-accent-700)", width: 32, textAlign: "right" }}>{t.progress}%</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
