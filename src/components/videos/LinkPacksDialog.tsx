"use client";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { packCounts } from "../vm";

export function LinkPacksDialog({ videoId }: { videoId: string }) {
  const { state, close, run } = useWb();
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const toggle = (pid: string) => {
    const on = video.packIds.includes(pid);
    void run(api.patch(`/api/videos/${videoId}`, { packIds: on ? video.packIds.filter((x) => x !== pid) : [...video.packIds, pid] }));
  };
  return (
    <Dialog width={520} onClose={close}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>关联资源包</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ fontSize: 13, color: "var(--color-neutral-700)", marginTop: -6 }}>关联后整包出现在资源面板；未关联的资源包也可在「其他资源包」中单独引用。</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {!state.packs.length && <div style={{ fontSize: 13, color: "var(--color-neutral-600)", padding: "12px 0" }}>还没有资源包</div>}
        {state.packs.map((p) => {
          const on = video.packIds.includes(p.id);
          return (
            <button key={p.id} onClick={() => toggle(p.id)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 7, font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "transparent" }}>
              <span style={{ width: 16, height: 16, flex: "none", border: "1px solid var(--color-accent)", background: on ? "var(--color-accent)" : "transparent", color: "var(--color-bg)", display: "flex", alignItems: "center", justifyContent: "center" }}>{on && <Icon name="check" size={12} />}</span>
              <span style={{ flex: 1, fontWeight: 500 }}>{p.name}</span>
              <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{packCounts(state.resources.filter((r) => r.packId === p.id))}</span>
            </button>
          );
        })}
      </div>
      <div className="dialog-actions"><button className="btn btn-primary" onClick={close}>完成</button></div>
    </Dialog>
  );
}
