"use client";
import { useEffect, useState } from "react";
import type { User } from "@/lib/types";
import { api } from "../api";
import { Spinner } from "../ui/Icon";
import { QuotaBar } from "../UserMenu";
import { useAdmin } from "./AdminFrame";

type Row = { user: User; videoSec: number; images: number; tasks: number; failed: number };
type Data = { totals: Omit<Row, "user">; users: Row[]; daily: { day: string; videoSec: number }[] };
const card: React.CSSProperties = { background: "var(--color-surface)", borderRadius: 8, boxShadow: "var(--shadow-sm)" };
const rate = (failed: number, tasks: number) => (tasks ? `${((failed / tasks) * 100).toFixed(1)}%` : "—");
const near = (r: Row) => r.videoSec >= r.user.quotaVideoSec * 0.9 || r.images >= r.user.quotaImages * 0.9;

/** 用量统计 (design v29): this month's totals, everyone's video seconds per day, and each user against their quota. */
export function UsageAdmin() {
  const { toast } = useAdmin();
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => { api.get<Data>("/api/admin/usage").then(setData, (e: Error) => toast(e.message)); }, [toast]);
  if (!data) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={20} /></div>;
  const t = data.totals;
  const active = data.users.filter((r) => r.user.status !== "invited");
  const stats = [
    { l: "视频生成", v: `${t.videoSec} 秒`, sub: `约 ${(t.videoSec / 60).toFixed(1)} 分钟成片` },
    { l: "图片生成", v: `${t.images} 张`, sub: "含超分、引用编辑与 FaceSwap" },
    { l: "任务数", v: String(t.tasks), sub: `${active.filter((r) => r.tasks > 0).length} 位用户有生成` },
    { l: "失败率", v: rate(t.failed, t.tasks), sub: `${t.failed} 个任务失败` },
  ];
  const max = Math.max(...data.daily.map((d) => d.videoSec), 1);
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
        {stats.map((c) => (
          <div key={c.l} style={{ ...card, display: "flex", flexDirection: "column", gap: 4, padding: "16px 18px" }}>
            <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{c.l}</span>
            <span style={{ fontFamily: "var(--font-heading)", fontWeight: 700, fontSize: 28, lineHeight: 1.1 }}>{c.v}</span>
            <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{c.sub}</span>
          </div>
        ))}
      </div>
      <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: "16px 18px" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}><span style={{ fontWeight: 700, fontSize: 14, flex: 1 }}>近 14 天 · 视频生成秒数</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>全体用户</span></div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 150 }}>
          {data.daily.map((d, i) => (
            <div key={d.day} title={`${d.day} · ${d.videoSec} 秒`} style={{ flex: 1, minWidth: 0, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: 4 }}>
              <span style={{ fontSize: 10, color: "var(--color-neutral-600)" }}>{d.videoSec || ""}</span>
              <span style={{ width: "100%", maxWidth: 34, height: Math.max(2, Math.round((d.videoSec / max) * 120)), borderRadius: "3px 3px 0 0", background: i === data.daily.length - 1 ? "var(--color-accent)" : "var(--color-accent-300)", display: "block" }} />
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, borderTop: "1px solid var(--color-divider)", paddingTop: 6 }}>
          {data.daily.map((d) => <span key={d.day} style={{ flex: 1, minWidth: 0, textAlign: "center", fontSize: 10, color: "var(--color-neutral-600)" }}>{d.day}</span>)}
        </div>
      </div>
      <div style={{ ...card, overflow: "auto" }}>
        <table className="table" style={{ width: "100%", minWidth: 720 }}>
          <thead><tr><th>用户</th><th style={{ width: 220 }}>视频（秒）</th><th style={{ width: 110 }}>图片（张）</th><th style={{ width: 90 }}>任务</th><th style={{ width: 90 }}>失败率</th></tr></thead>
          <tbody>
            {[...active].sort((a, b) => b.videoSec - a.videoSec).map((r) => (
              <tr key={r.user.id}>
                <td>
                  <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600 }}>
                    <span style={{ width: 24, height: 24, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 11, fontWeight: 700 }}>{r.user.name.slice(0, 1)}</span>
                    {r.user.name}{near(r) && <span className="tag tag-accent" style={{ fontSize: 10, padding: "0 6px" }}>额度将用尽</span>}
                  </span>
                </td>
                <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ flex: 1 }}><QuotaBar used={r.videoSec} quota={r.user.quotaVideoSec} unit="秒" height={6} /></span><span style={{ fontSize: 12, width: 72, textAlign: "right" }}>{r.videoSec} / {r.user.quotaVideoSec}</span></div></td>
                <td style={{ fontSize: 13 }}>{r.images} / {r.user.quotaImages}</td>
                <td style={{ fontSize: 13 }}>{r.tasks}</td>
                <td style={{ fontSize: 13 }}>{rate(r.failed, r.tasks)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
