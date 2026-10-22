"use client";
import type { MemoryRisk } from "@/lib/comfy/memory";
import { Corners, Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";

const gb = (b: number) => Math.round(b / 2 ** 30);

/** 内存风险 before 生成: comparable segments took the machine near its RAM limit; the user decides. */
export function MemoryRiskDialog({ risk, onGo, onClose }: { risk: MemoryRisk; onGo: () => void; onClose: () => void }) {
  return (
    <Dialog width={500} onClose={onClose}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className="dialog-title" style={{ flex: 1 }}>内存可能不够</span>
        <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="关闭"><Icon name="x" size={18} /></button>
      </div>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--color-neutral-800)" }}>
        最近 {risk.jobs} 个规模相近（分辨率 × 时长）的片段在这台 ComfyUI 上运行时，整机内存用到约 {gb(risk.peakUsed)} / {gb(risk.total)} GB。
        继续生成的话，ComfyUI 可能因内存不足被系统终止：这个片段会失败，ComfyUI 会自动重启。
      </p>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--color-neutral-700)" }}>降低分辨率、缩短时长或关掉精修放大，可以减少内存占用。</p>
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={onClose}>取消</button>
        <button className="btn btn-primary blueprint" onClick={onGo}><Icon name="sparkle" size={13} />仍要生成<Corners /></button>
      </div>
    </Dialog>
  );
}
