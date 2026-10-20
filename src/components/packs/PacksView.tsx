"use client";
import { api } from "../api";
import { OwnerTag } from "../Owner";
import { useWb } from "../ctx";
import { Corners } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { PrimaryButton } from "../ui/PrimaryButton";
import { Thumb } from "../ui/Thumb";
import { packCounts } from "../vm";
import type { Pack } from "@/lib/types";

export function PacksView() {
  const { state, go, run } = useWb();
  const newPack = async () => {
    const out = await run(api.post<{ pack: Pack }>("/api/packs"));
    if (out) go({ v: "pack", id: out.pack.id });
  };
  return (
    <div style={{ flex: 1, overflow: "auto", padding: "var(--space-8)" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: "var(--space-4)", marginBottom: "var(--space-6)", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h6 style={{ color: "var(--color-accent-700)" }}>Resource Packs</h6>
            <h2 style={{ margin: 0 }}>资源包</h2>
            <p className="text-muted" style={{ margin: "4px 0 0", fontSize: 14 }}>按主题归类图片、视频、音频素材；一个资源包可被多个视频关联。</p>
          </div>
          <PrimaryButton onClick={newPack}><Icon name="plus" />新建资源包</PrimaryButton>
        </div>
        {state.packs.length === 0 && (
          <div style={{ padding: "80px 0", display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--space-3)", color: "var(--color-neutral-600)" }}>
            <Icon name="pkg" size={28} /><span>还没有资源包</span>
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: "var(--space-6)" }}>
          {state.packs.map((p) => {
            const res = state.resources.filter((r) => r.packId === p.id);
            const linked = state.videos.filter((v) => v.packIds.includes(p.id)).length;
            return (
              <div key={p.id} className="card blueprint hov-tint" onClick={() => go({ v: "pack", id: p.id })} style={{ cursor: "pointer", gap: "var(--space-3)" }}>
                <Corners />
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 4 }}>
                  {[0, 1, 2, 3].map((i) => (res[i] ? <Thumb key={i} res={res[i]} size="pick" bare /> : <div key={i} style={{ aspectRatio: "1" }} />))}
                </div>
                <div>
                  <div className="card-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>{p.name}<OwnerTag ownerId={p.ownerId} /></div>
                  <p className="card-body" style={{ marginTop: 2 }}>{p.description || "—"}</p>
                </div>
                <div className="card-meta" style={{ justifyContent: "space-between" }}><span>{packCounts(res)}</span><span>关联 {linked} 个视频</span></div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
