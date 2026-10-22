"use client";
import { useCallback, useEffect, useState } from "react";
import type { MemoryStats } from "@/lib/comfy/memory";
import { api } from "../api";
import { Icon, Spinner } from "../ui/Icon";
import { useAdmin } from "./AdminFrame";

type Server = {
  url: string; online: boolean; users: { id: string; name: string }[]; active: number;
  stats?: MemoryStats; lastFree?: { at: number; reason: string };
};
type JobMem = {
  id: string; at: number; user: string; workflowName: string; label: string; whereLabel: string; genDims?: string; durationSec?: number;
  status: string; server: string; peakUsed: number; total: number;
};
const STATUS: Record<string, string> = { success: "完成", error: "失败", cancelled: "已终止", running: "运行中", queued: "排队中" };
const card: React.CSSProperties = { background: "var(--color-surface)", borderRadius: 8, boxShadow: "var(--shadow-sm)" };
const GB = 2 ** 30;
const gb = (b: number) => (b / GB).toFixed(1);
const time = (at: number) => new Date(at).toLocaleTimeString("zh-CN", { hour12: false });
/** Below this the platform frees idle ComfyUIs on its own (comfy/memory.ts LOW_RAM). */
const LOW_RAM = 16 * GB;
/** At this share of RAM in use 生成 asks first (comfy/memory.ts RISK_SHARE). */
const RISK_SHARE = 0.9;
const when = (at: number) => new Date(at).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

function Meter({ label, used, total, low }: { label: string; used: number; total: number; low?: boolean }) {
  const pct = total ? Math.min(100, Math.round((used / total) * 100)) : 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <span style={{ display: "flex", gap: 6, fontSize: 12, color: "var(--color-neutral-700)" }}>
        <span style={{ flex: 1 }}>{label}</span><span>{gb(used)} / {gb(total)} GB</span>
      </span>
      <span style={{ height: 6, borderRadius: 3, background: "var(--color-neutral-200)", display: "block" }}>
        <span style={{ display: "block", height: "100%", width: `${pct}%`, borderRadius: 3, background: low ? "var(--color-accent-800)" : "var(--color-accent)" }} />
      </span>
    </div>
  );
}

/** ComfyUI 服务: memory, queue and 释放内存 for each ComfyUI the platform uses, refreshed every 5 s. */
export function ComfyAdmin() {
  const { toast } = useAdmin();
  const [servers, setServers] = useState<Server[] | null>(null);
  const [jobs, setJobs] = useState<JobMem[]>([]);
  const [freeing, setFreeing] = useState<string | null>(null);
  const load = useCallback(() => api.get<{ servers: Server[]; jobs: JobMem[] }>("/api/admin/comfy").then((d) => { setServers(d.servers); setJobs(d.jobs); }, (e: Error) => toast(e.message)), [toast]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);
  const free = async (url: string) => {
    setFreeing(url);
    try {
      await api.post("/api/admin/comfy/free", { url });
      toast("已请求释放：空闲时立即执行，正在生成时在当前任务结束后执行");
      void load();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setFreeing(null);
    }
  };
  if (!servers) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={20} /></div>;
  return (
    <>
      {servers.map((s) => {
        const st = s.stats;
        return (
          <div key={s.url} style={{ ...card, display: "flex", flexDirection: "column", gap: 14, padding: "16px 18px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <Icon name="server" />
              <span style={{ fontFamily: "var(--font-mono, monospace)", fontSize: 14, fontWeight: 600 }}>{s.url}</span>
              <span className={s.online ? "tag tag-accent" : "tag tag-neutral"} style={{ fontSize: 11 }}>{s.online ? "在线" : "未响应"}</span>
              <span style={{ flex: 1 }} />
              <button className="btn btn-secondary" disabled={!s.online || freeing === s.url} onClick={() => void free(s.url)} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                {freeing === s.url ? <Spinner size={14} /> : <Icon name="trash" size={15} />}释放内存
              </button>
            </div>
            <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>使用者：{s.users.map((u) => u.name).join("、")}</span>
            {st ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 16 }}>
                <Meter label="内存（整机）" used={st.ramTotal - st.ramFree} total={st.ramTotal} low={st.ramFree < LOW_RAM} />
                <Meter label="显存" used={st.vramTotal - st.vramFree} total={st.vramTotal} />
                <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--color-neutral-700)" }}>
                  <span>队列：运行 {st.running} · 排队 {st.pending}（平台任务 {s.active}）</span>
                  <span>最近释放：{s.lastFree ? `${time(s.lastFree.at)} · ${s.lastFree.reason}` : "—"}</span>
                </div>
              </div>
            ) : (
              <span style={{ fontSize: 13, color: "var(--color-neutral-700)" }}>没有响应：ComfyUI 可能已停止。有任务时，连续 1 分钟连不上会把它的任务标为失败。</span>
            )}
            {st && <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>更新于 {time(st.at)}</span>}
          </div>
        );
      })}
      <div style={{ ...card, overflow: "auto" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "14px 18px 6px" }}>
          <span style={{ fontWeight: 700, fontSize: 14, flex: 1 }}>最近片段任务的内存</span>
          <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>运行时每 5 秒记录一次整机内存，取最高占用</span>
        </div>
        {jobs.length ? (
          <table className="table" style={{ width: "100%", minWidth: 820 }}>
            <thead><tr><th style={{ width: 110 }}>时间</th><th style={{ width: 90 }}>提交人</th><th>片段</th><th style={{ width: 130 }}>规格</th><th style={{ width: 200 }}>整机内存峰值</th><th style={{ width: 70 }}>结果</th></tr></thead>
            <tbody>
              {jobs.map((j) => {
                const high = j.peakUsed >= RISK_SHARE * j.total;
                return (
                  <tr key={j.id}>
                    <td style={{ fontSize: 12 }}>{when(j.at)}</td>
                    <td style={{ fontSize: 13 }}>{j.user}</td>
                    <td style={{ fontSize: 12 }} title={j.workflowName}>{j.whereLabel} · {j.label}<div style={{ color: "var(--color-neutral-600)" }}>{j.workflowName}</div></td>
                    <td style={{ fontSize: 12 }}>{j.genDims} · {j.durationSec} 秒</td>
                    <td><Meter label={high ? "接近上限" : ""} used={j.peakUsed} total={j.total} low={high} /></td>
                    <td style={{ fontSize: 12 }}>{STATUS[j.status] ?? j.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p style={{ margin: 0, padding: "4px 18px 16px", fontSize: 13, color: "var(--color-neutral-700)" }}>还没有记录。片段任务运行时会记下整机内存的最高占用。</p>
        )}
      </div>
      <div style={{ ...card, display: "flex", flexDirection: "column", gap: 6, padding: "14px 18px", fontSize: 12, lineHeight: 1.7, color: "var(--color-neutral-700)" }}>
        <span style={{ fontWeight: 700, color: "var(--color-text)" }}>自动释放</span>
        <span>· 提交的任务要加载上一个任务没用到的模型时（例如文生视频之后跑引用），先让 ComfyUI 释放内存，避免两个基础模型同时占着内存。</span>
        <span>· ComfyUI 空闲 10 分钟后释放一次；整机可用内存低于 16 GB 时，释放空闲的 ComfyUI（最多每 2 分钟一次）。</span>
        <span>· 释放后下一个任务要重新加载模型，会慢一些。正在生成的任务不会被打断，释放在它结束后执行。</span>
        <span style={{ fontWeight: 700, color: "var(--color-text)", marginTop: 6 }}>生成前的内存提醒</span>
        <span>· 点「生成片段」时，如果同一台 ComfyUI 上最近 5 个规模相近（分辨率 × 时长相差不超过约 25%）的片段，整机内存峰值的中位数达到 90%，会先弹窗提醒，由用户决定是否继续。没有同类记录时不提醒。</span>
      </div>
    </>
  );
}
