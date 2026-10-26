"use client";
import { featureOn } from "@/lib/recipes";
import { MIcon } from "./MIcon";
import { useM } from "./shell";
import { Empty, PageTitle, ResThumb } from "./ui";

const TYPES = [["image", "图片"], ["video", "视频"], ["audio", "音频"], ["voice", "音色"]] as const;

/**
 * 资源包 (design isPacks, 23): 新建资源包, the tools (AI 生成图片, AI 设计音色, FaceSwap when 功能 is on), then a card
 * per pack — four thumbnails, the description, counts per type.
 */
export function PacksScreen() {
  const m = useM();
  const { state } = m;
  const packs = state.packs.filter((p) => !m.hidden.has(p.id));
  const tools = [
    { label: "AI 生成图片", sub: "文生图 · 引用编辑", icon: "image", on: () => m.openSheet({ k: "ai" }) },
    { label: "AI 设计音色", sub: "3 个候选试听", icon: "sparkle", on: () => (packs[0] ? m.openSheet({ k: "vdesign", packId: packs[0].id }) : m.toast("先新建一个资源包")) },
    ...(featureOn(state.config, "tools") ? [{ label: "FaceSwap", sub: "2 张图 → 1 张图", icon: "swap", on: () => m.openSheet({ k: "faceswap" }) }] : []),
  ];
  return (
    <>
      <PageTitle title="资源包" sub="按主题归类素材 · 一个资源包可被多个视频关联"
        right={<button className="btn btn-primary" onClick={() => m.openSheet({ k: "newPack" })} aria-label="新建资源包" style={{ width: 44, height: 44, padding: 0, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center" }}><MIcon name="plus" size={20} /></button>} />
      <div className="m-scroll" style={{ padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8 }}>
          {tools.map((t) => (
            <button key={t.label} className="m-card" onClick={t.on} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, minHeight: 92, padding: 12 }}>
              <span style={{ width: 34, height: 34, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-700)" }}><MIcon name={t.icon} size={20} /></span>
              <span style={{ display: "flex", flexDirection: "column", gap: 1 }}><span style={{ fontSize: 14, fontWeight: 800 }}>{t.label}</span><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{t.sub}</span></span>
            </button>
          ))}
        </div>
        <span style={{ fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)", marginTop: 4 }}>全部资源包</span>
        {packs.map((p) => {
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
        {!packs.length && <Empty text="还没有资源包，点右上角「+」新建" dashed />}
      </div>
    </>
  );
}
