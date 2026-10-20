"use client";
import { useEffect, useState } from "react";
import { api } from "../api";
import { Spinner } from "../ui/Icon";
import { takeTime } from "../vm";
import { useAdmin } from "./AdminFrame";

type Entry = { id: string; at: number; actorName: string; type: "login" | "user" | "setting"; action: string; detail: string };
const TYPE = { login: { l: "登录", c: "tag tag-neutral" }, user: { l: "用户", c: "tag tag-accent" }, setting: { l: "设置", c: "tag tag-outline" } } as const;
const TABS = [["all", "全部"], ["user", "用户"], ["setting", "设置"], ["login", "登录"]] as const;

/** 操作日志 (design v29): sign-ins, user changes and setting saves, newest first, filtered by type. */
export function LogAdmin() {
  const { toast } = useAdmin();
  const [type, setType] = useState<(typeof TABS)[number][0]>("all");
  const [entries, setEntries] = useState<Entry[] | null>(null);
  useEffect(() => {
    api.get<{ entries: Entry[] }>(`/api/admin/log?type=${type}`).then((r) => setEntries(r.entries), (e: Error) => toast(e.message));
  }, [type, toast]);
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div className="seg">{TABS.map(([k, l]) => <label key={k} className="seg-opt" style={{ fontSize: 13 }}><input type="radio" checked={type === k} onChange={() => setType(k)} />{l}</label>)}</div>
        <span style={{ flex: 1 }} />
        {entries && <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{entries.length} 条记录</span>}
      </div>
      {!entries ? <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={20} /></div> : (
        <div style={{ background: "var(--color-surface)", borderRadius: 8, boxShadow: "var(--shadow-sm)", overflow: "auto" }}>
          <table className="table" style={{ width: "100%", minWidth: 640 }}>
            <thead><tr><th style={{ width: 130 }}>时间</th><th style={{ width: 130 }}>操作人</th><th style={{ width: 80 }}>类型</th><th style={{ width: 150 }}>操作</th><th>对象 / 详情</th></tr></thead>
            <tbody>
              {entries.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{takeTime(l.at)}</td>
                  <td style={{ fontSize: 13, fontWeight: 600 }}>{l.actorName}</td>
                  <td><span className={TYPE[l.type].c} style={{ fontSize: 10, padding: "0 6px" }}>{TYPE[l.type].l}</span></td>
                  <td style={{ fontSize: 13 }}>{l.action}</td>
                  <td style={{ fontSize: 13, color: "var(--color-neutral-700)" }}>{l.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!entries.length && <div style={{ padding: 28, textAlign: "center", fontSize: 13, color: "var(--color-neutral-600)" }}>还没有记录</div>}
        </div>
      )}
    </>
  );
}
