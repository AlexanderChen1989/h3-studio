"use client";
import { useCallback, useEffect, useState } from "react";
import type { AdminQuotaRequest } from "@/lib/types";
import { api } from "../api";
import { Icon } from "../ui/Icon";
import { takeTime } from "../vm";
import { useAdmin } from "./AdminFrame";

/**
 * 用户管理 · 额度申请 (员工移动端 2026-10-26): pending requests above the user table. 批准 sets the user's monthly video
 * quota to the number typed (default: current + 60 s) at once; 拒绝 leaves it.
 */
export function QuotaRequests({ onDecided }: { onDecided: () => void }) {
  const { toast, refreshPending } = useAdmin();
  const [reqs, setReqs] = useState<AdminQuotaRequest[]>([]);
  const [quota, setQuota] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => setReqs((await api.get<{ requests: AdminQuotaRequest[] }>("/api/admin/quota-requests")).requests), []);
  useEffect(() => { load().catch((e: Error) => toast(e.message)); }, [load, toast]);
  const pending = reqs.filter((r) => r.status === "pending" && r.user);
  if (!pending.length) return null;
  const decide = async (r: AdminQuotaRequest, approve: boolean) => {
    const u = r.user!;
    const next = Number(quota[r.id] ?? u.quotaVideoSec + 60);
    setBusy(r.id);
    try {
      await api.post(`/api/admin/quota-requests/${r.id}`, approve ? { action: "approve", quotaVideoSec: next } : { action: "reject" });
      toast(approve ? `已批准 · ${u.name} 的视频额度调整为 ${next} 秒` : `已拒绝 ${u.name} 的额度申请`);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(null);
    await load().catch(() => undefined);
    refreshPending();
    onDecided();
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 14, borderRadius: 8, background: "var(--color-accent-100)" }}>
      <span style={{ fontSize: 13, fontWeight: 700, color: "var(--color-accent-800)" }}>额度申请 · 待处理 {pending.length}</span>
      {pending.map((r) => {
        const u = r.user!;
        const value = quota[r.id] ?? String(u.quotaVideoSec + 60);
        const n = Number(value);
        return (
          <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "10px 12px", borderRadius: 6, background: "var(--color-surface)" }}>
            <div style={{ flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{u.name} <span style={{ fontSize: 12, fontWeight: 400, color: "var(--color-neutral-600)" }}>{u.email} · {takeTime(r.createdAt)}</span></span>
              <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>本月视频已用 {Math.round(r.usedVideoSec)} / {u.quotaVideoSec} 秒{r.note ? ` · 「${r.note}」` : ""}</span>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--color-neutral-700)" }}>
              新额度
              <input className="input" type="number" min={0} step={10} value={value} onChange={(e) => setQuota((q) => ({ ...q, [r.id]: e.target.value }))} style={{ width: 96 }} />
              秒
            </label>
            <button className="btn btn-primary" disabled={busy === r.id || !value.trim() || !Number.isInteger(n) || n < 0} onClick={() => void decide(r, true)} style={{ gap: 5 }}><Icon name="check" size={14} />批准</button>
            <button className="btn btn-secondary" disabled={busy === r.id} onClick={() => void decide(r, false)}>拒绝</button>
          </div>
        );
      })}
    </div>
  );
}
