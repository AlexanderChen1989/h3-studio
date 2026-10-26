"use client";
import { useState } from "react";
import { api } from "../../api";
import { useM } from "../shell";
import { SheetHead } from "../ui";

/** 申请增加视频额度 (closure 08): an optional note for the admin; one pending request at a time. */
export function QuotaSheet() {
  const m = useM();
  const q = m.quota;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const out = await m.run(api.post("/api/quota-requests", { note: note.trim() || undefined }), "已向管理员申请增加视频额度");
    setBusy(false);
    if (out) m.closeSheet();
  };
  return (
    <>
      <SheetHead title="申请增加视频额度" sub={`本月已用 ${q.used} / ${q.quota} 秒${q.reserved ? ` · 生成中预占 ${q.reserved} 秒` : ""} · 剩余 ${q.remaining} 秒`} onClose={m.closeSheet} />
      <div style={{ flex: "none", padding: "0 16px 8px", display: "flex", flexDirection: "column", gap: 10 }}>
        <textarea className="m-field" aria-label="申请说明" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="说明一下用途（可选），例如：预告片还差 3 个片段"
          style={{ width: "100%", minHeight: 84, padding: "10px 12px", lineHeight: 1.5, resize: "none" }} />
        <button className="btn btn-primary" onClick={() => void send()} disabled={busy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16 }}>提交申请</button>
        <span style={{ fontSize: 12, lineHeight: 1.5, textAlign: "center", color: "var(--color-neutral-600)" }}>管理员批准后额度立即生效；处理结果在「我的」里可以看到。</span>
      </div>
    </>
  );
}
