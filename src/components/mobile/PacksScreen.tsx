"use client";
import type { Pack } from "@/lib/types";
import { api } from "../api";
import { MIcon } from "./MIcon";
import { useM } from "./shell";
import { Empty, PageTitle, ResThumb, useOnce } from "./ui";

const TYPES = [["image", "图片"], ["video", "视频"], ["audio", "音频"], ["voice", "音色"]] as const;

/** 资源包 (design isPacks): a card per pack — four thumbnails, the description, counts per type. */
export function PacksScreen() {
  const m = useM();
  const { state } = m;
  const creating = useOnce();
  const newPack = async () => {
    const out = await m.run(api.post<{ pack: Pack }>("/api/packs"));
    if (out) m.go(`/mobile/packs/${out.pack.id}`);
  };
  return (
    <>
      <PageTitle title="资源包" sub="图片、视频、音频与音色素材 · 可拍照上传、录制音色"
        right={<button className="btn btn-primary" onClick={() => void creating.once(newPack)} disabled={creating.busy} aria-label="新建资源包" style={{ width: 44, height: 44, padding: 0, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center" }}><MIcon name="plus" size={20} /></button>} />
      <div className="m-scroll" style={{ padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        {state.packs.map((p) => {
          const res = state.resources.filter((r) => r.packId === p.id && !m.hidden.has(r.id));
          const counts = TYPES.map(([t, l]) => [l, res.filter((r) => r.type === t).length] as const).filter(([, n]) => n).map(([l, n]) => `${l} ${n}`).join(" · ") || "空";
          const mosaic = [...res.slice(0, 4), ...Array<null>(Math.max(0, 4 - res.length)).fill(null)];
          return (
            <button key={p.id} className="m-card" onClick={() => m.go(`/mobile/packs/${p.id}`)} style={{ display: "flex", alignItems: "center", gap: 12, padding: 12 }}>
              <div style={{ flex: "none", width: 72, height: 72, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 3, borderRadius: 9, overflow: "hidden" }}>
                {mosaic.map((r, i) => (r ? <ResThumb key={r.id} r={r} icon={13} /> : <span key={i} style={{ background: "var(--color-neutral-200)" }} />))}
              </div>
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontWeight: 800, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
                {p.description && <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--color-neutral-600)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{p.description}</span>}
                <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{counts}</span>
              </div>
              <span style={{ color: "var(--color-neutral-500)" }}><MIcon name="fwd" size={18} /></span>
            </button>
          );
        })}
        {!state.packs.length && <Empty text="还没有资源包，点右上角「+」新建" dashed />}
      </div>
    </>
  );
}
