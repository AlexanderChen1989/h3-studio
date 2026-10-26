"use client";
import { featureOn } from "@/lib/recipes";
import { downloadUrl } from "@/lib/urls";
import { api } from "../api";
import { useGenerate } from "./generate";
import { MIcon } from "./MIcon";
import { historyRows, targetHref, taskRows, type HistRow } from "./mvm";
import { useM } from "./shell";
import { DANGER, Empty, PageTitle } from "./ui";

const group: React.CSSProperties = { fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" };
const ellipsis: React.CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };

/**
 * 任务 (design isTasks): 进行中 in ComfyUI's order with 终止 / 取消 (two taps) and 全部终止 for my own jobs (round 3),
 * then 最近 with 重试 / 查看 / 下载. The ComfyUI line shows when 连接状态 is on.
 */
export function TasksScreen() {
  const m = useM();
  const gen = useGenerate();
  const tasks = taskRows(m.state);
  const hist = historyRows(m.state);
  const mine = m.state.jobs.filter((j) => j.ownerId === m.state.me?.id).length;
  const armedAll = m.arm === "cxall";
  const stopAll = () => m.armOr("cxall", () => void m.run(api.post("/api/queue/cancel", { all: true, mine: true }), `已终止全部 ${mine} 个任务 · 预占的额度已释放`));
  const status = featureOn(m.state.config, "comfyStatus") ? `ComfyUI ${m.state.comfy.connected ? "已连接" : "未连接"} · ` : "";
  const cancel = (jobId: string) => m.armOr(`cx:${jobId}`, () => void m.run(api.post("/api/queue/cancel", { jobId }), "已终止 · 预占的额度已释放"));
  // 取消导出 (round 3): two taps, like 终止.
  const cancelExport = (id: string) => m.armOr(`cx:exp:${id}`, () => void m.run(api.post(`/api/exports/${id}/cancel`), "已取消导出"));
  const act = (h: HistRow) => {
    const a = h.act;
    if (!a) return;
    if (a.k === "download") window.location.href = downloadUrl(a.file, a.name);
    else if (a.k === "retry") void gen.generate(a.segId);
    else m.go(targetHref(a.to));
  };
  return (
    <>
      <PageTitle title="任务" sub={`${status}按顺序执行 · 生成中的秒数会先占用额度`}
        right={mine >= 2 && featureOn(m.state.config, "queue") ? (
          <button className="btn btn-secondary" onClick={stopAll} style={{ flex: "none", minHeight: 40, padding: "0 12px", fontSize: 13, gap: 5, color: armedAll ? DANGER : "var(--color-neutral-800)" }}><MIcon name="stop" size={13} />{armedAll ? "再点一次全部终止" : "全部终止"}</button>
        ) : undefined} />
      <div className="m-scroll" style={{ padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={group}>进行中 · {tasks.length}</span>
        {tasks.map((t) => {
          const armed = m.arm === (t.exportId ? `cx:exp:${t.exportId}` : `cx:${t.jobId}`);
          return (
            <div key={t.key} style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 12px 12px 14px", borderRadius: 12, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ flex: "none", width: 36, height: 36, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-700)" }}><MIcon name={t.icon} size={18} /></span>
                <button onClick={() => t.to && m.go(targetHref(t.to))} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: t.to ? "pointer" : "default" }}>
                  <span style={{ fontSize: 15, fontWeight: 700, ...ellipsis }}>{t.title}</span>
                  <span style={{ fontSize: 12, color: "var(--color-neutral-600)", ...ellipsis }}>{t.sub}</span>
                </button>
                {(t.jobId || t.exportId) && (
                  <button onClick={() => (t.exportId ? cancelExport(t.exportId) : cancel(t.jobId!))} style={{ flex: "none", height: 40, padding: "0 12px", borderRadius: 9, border: "1px solid var(--color-divider)", background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 700, color: armed ? DANGER : "var(--color-neutral-800)", display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                    <MIcon name="stop" size={13} />{t.exportId ? (armed ? "确认取消" : "取消") : armed ? "确认终止" : "终止"}
                  </button>
                )}
              </div>
              {t.head && (
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ flex: 1, height: 5, borderRadius: 3, background: "var(--color-accent-200)", position: "relative", overflow: "hidden" }}><span style={{ position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 3, width: `${t.progress}%`, background: "var(--color-accent)" }} /></span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-accent-700)", minWidth: 34, textAlign: "right" }}>{t.progress}%</span>
                </div>
              )}
              {t.wait && <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{t.wait}</span>}
            </div>
          );
        })}
        {!tasks.length && <Empty text="没有进行中的任务" dashed />}
        <span style={{ ...group, marginTop: 10 }}>最近</span>
        <div style={{ display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)", overflow: "hidden" }}>
          {hist.map((h, i) => (
            <div key={h.key} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 60, padding: "8px 12px 8px 14px", borderTop: i ? "1px solid var(--color-divider)" : 0 }}>
              <span style={{ flex: "none", width: 8, height: 8, borderRadius: "50%", background: h.failed ? DANGER : "var(--color-accent)" }} />
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 14, fontWeight: 700, ...ellipsis }}>{h.title}</span>
                <span style={{ fontSize: 12, color: h.failed ? DANGER : "var(--color-neutral-600)", ...ellipsis }}>{h.sub}</span>
              </div>
              <span style={{ flex: "none", fontSize: 11, color: "var(--color-neutral-600)" }}>{h.time}</span>
              {h.act && <button onClick={() => act(h)} style={{ flex: "none", height: 36, padding: "0 10px", borderRadius: 8, border: 0, background: "var(--color-accent-100)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-accent-800)", cursor: "pointer" }}>{h.actLabel}</button>}
            </div>
          ))}
          {!hist.length && <div style={{ padding: 18, textAlign: "center", fontSize: 13, color: "var(--color-neutral-600)" }}>最近 3 天没有结束的任务</div>}
        </div>
      </div>
    </>
  );
}
