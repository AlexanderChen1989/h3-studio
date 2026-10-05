"use client";
import { useState } from "react";
import { dimsLabel, RATIOS, videoDims, type Ratio, type Res } from "@/lib/dims";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Seg } from "../ui/Seg";

export function OutputDialog({ videoId }: { videoId: string }) {
  const { state, close, run } = useWb();
  const video = state.videos.find((v) => v.id === videoId);
  const [ratio, setRatio] = useState<Ratio>(video?.ratio ?? "16:9");
  const [res, setRes] = useState<Res>(video?.res ?? "768P");
  if (!video) return null;
  const target = dimsLabel(videoDims(ratio, res));
  const segs = state.segments.filter((s) => s.videoId === videoId);
  const stale = segs.filter((s) => s.status === "done" && s.genDims && s.genDims !== target).length;
  const hasFrames = segs.some((s) => s.mode === "frames");
  const save = async () => {
    if (await run(api.patch(`/api/videos/${videoId}`, { ratio, res }), `输出设置已更新 · ${ratio} · ${target}`)) close();
  };
  return (
    <Dialog width={600} onClose={close}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>视频输出设置</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ fontSize: 13, color: "var(--color-neutral-700)", marginTop: -6 }}>对整个视频生效，所有片段按此画幅与分辨率由 MiniMax H3 生成。</div>
      <div className="field"><label>画幅</label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(84px,1fr))", gap: "var(--space-2)" }}>
          {RATIOS.map((o) => {
            const [a, b] = o.r.split(":").map(Number);
            const on = o.r === ratio;
            return (
              <button key={o.r} onClick={() => setRatio(o.r)} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "12px 6px 10px", borderRadius: 8, font: "inherit", color: "inherit", cursor: "pointer", border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
                <span style={{ height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ width: Math.round(a >= b ? 40 : (40 * a) / b), height: Math.round(a >= b ? (40 * b) / a : 40), borderRadius: 5, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-neutral-500)"}`, background: on ? "var(--color-accent-200)" : "transparent" }} />
                </span>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{o.r}</span>
                <span style={{ fontSize: 10, color: "var(--color-neutral-600)" }}>{o.hint}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="field"><label>分辨率</label>
        <Seg<Res> value={res} onChange={setRes} options={[{ value: "768P", label: "768P · 快速" }, { value: "2K", label: "2K · 1440p" }]} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", padding: "12px 14px", borderRadius: 8, background: "var(--color-neutral-100)" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>输出尺寸</span>
          <span style={{ fontSize: 20, fontWeight: 700 }}>{target}</span>
        </div>
        <span style={{ fontSize: 12, color: "var(--color-neutral-700)", textAlign: "right" }}>24 fps · 片段 5–15s{res === "2K" ? <><br />768P 生成 + RTX 超分</> : null}</span>
      </div>
      {hasFrames && <div style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-700)" }}>提示：首尾帧图片会按画幅居中裁剪，请确保首帧构图与所选画幅一致。</div>}
      {stale > 0 && <div style={{ padding: "10px 12px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, lineHeight: 1.45 }}>更改后，{stale} 个已完成片段需要按新设置重新生成才能导出。</div>}
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={save}>保存</button>
      </div>
    </Dialog>
  );
}
