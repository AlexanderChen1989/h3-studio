"use client";
import { useRef, useState } from "react";
import { MAX_AUDIO_REFS } from "@/lib/ref-voices";
import type { Resource } from "@/lib/types";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";
import { api } from "../../api";
import { segSubjects, segVoices } from "../../vm";
import { MIcon, Spin } from "../MIcon";
import { addRefBlock, packOrder } from "../mvm";
import { useM } from "../shell";
import { Badge, DANGER, ResThumb, SheetHead, TYPE_VIS, useQueue } from "../ui";

const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
const ellipsis: React.CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const tile: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", minWidth: 0, cursor: "pointer" };

/**
 * 添加引用素材 / 选择首帧 / 选择尾帧 (design rp): materials pack by pack, the video's linked packs first; tapping an added
 * one removes it; 拍照 stores the photo in the pack shown and uses it at once.
 */
export function PickSheet({ segId, slot }: { segId: string; slot: "ref" | "first" | "last" }) {
  const m = useM();
  const { state } = m;
  const [packId, setPackId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cam = useRef<HTMLInputElement>(null);
  const queue = useQueue();
  const seg = state.segments.find((s) => s.id === segId);
  const video = seg && state.videos.find((v) => v.id === seg.videoId);
  if (!seg || !video) return null;
  const isRef = slot === "ref";
  const order = packOrder(state.packs, video.packIds);
  const cur = order.find((p) => p.id === packId) ?? order[0];
  const subjects = segSubjects(seg, state.subjects).length;
  const rv = segVoices(seg, state.resources);
  const items = cur ? state.resources.filter((r) => r.packId === cur.id && r.status === "ready" && !m.hidden.has(r.id) && (isRef || r.type === "image")) : [];
  const setFrame = async (id: string) => {
    m.closeSheet();
    await m.run(api.patch(`/api/segments/${segId}`, slot === "first" ? { firstRes: id } : { lastRes: id }));
  };
  // Quick taps queue up, each against the refs the previous one left: a second tap must not drop the first.
  const pick = (r: Resource) => queue(async () => {
    if (!isRef) return setFrame(r.id);
    const s = m.latest();
    const now = s.segments.find((x) => x.id === segId);
    if (!now) return;
    if (now.refs.includes(r.id)) return void (await m.run(api.patch(`/api/segments/${segId}`, { refs: now.refs.filter((x) => x !== r.id) })));
    const why = addRefBlock(now, r, s.resources, segSubjects(now, s.subjects).length);
    if (why) return m.toast(why);
    await m.run(api.patch(`/api/segments/${segId}`, { refs: [...now.refs, r.id] }));
  });
  const shoot = async (file: File) => {
    if (!cur) return;
    setBusy(true);
    try {
      const up = await api.upload(file);
      const photo = (await api.post<{ resources: Resource[] }>(`/api/packs/${cur.id}/resources`, { uploads: [up] })).resources[0];
      const s = (await m.refresh()) ?? m.latest();
      const now = s.segments.find((x) => x.id === segId);
      if (!isRef) await setFrame(photo.id);
      else if (now) {
        const why = addRefBlock(now, photo, s.resources, subjects);
        if (why) m.toast(`已存入「${cur.name}」 · ${why}`);
        else await m.run(api.patch(`/api/segments/${segId}`, { refs: [...now.refs, photo.id] }), `已拍照并添加为 @${now.refs.length + 1}`);
      }
    } catch (e) {
      m.toast((e as Error).message);
    }
    setBusy(false);
  };
  const total = subjects + rv.total;
  return (
    <>
      <SheetHead title={isRef ? "添加引用素材" : slot === "first" ? "选择首帧" : "选择尾帧"} done onClose={m.closeSheet}
        sub={isRef ? <>引用 <b style={{ color: total >= MAX_REFS ? DANGER : "var(--color-text)" }}>{total}</b>/{MAX_REFS} · 音频 <b style={{ color: rv.audioCount >= MAX_AUDIO_REFS ? DANGER : "var(--color-text)" }}>{rv.audioCount}</b>/{MAX_AUDIO_REFS} · 再点一次可移除</> : undefined} />
      <div className="m-hscroll" style={{ flex: "none", margin: 0, paddingBottom: 10 }}>
        {order.map((p) => (
          <button key={p.id} className="m-chip" aria-pressed={p.id === cur?.id} onClick={() => setPackId(p.id)}>
            {video.packIds.includes(p.id) && <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-accent)" }} />}{p.name}
          </button>
        ))}
      </div>
      <div className="m-scroll" style={{ padding: "2px 16px 12px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
          {cur && (
            <button onClick={() => cam.current?.click()} disabled={busy} style={tile}>
              <div style={{ width: "100%", aspectRatio: "1", boxSizing: "border-box", borderRadius: 10, border: "1.5px dashed var(--color-neutral-400)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, color: "var(--color-accent-700)", fontSize: 13, fontWeight: 800 }}>
                {busy ? <Spin size={22} /> : <MIcon name="camera" size={22} />}{busy ? "上传中" : "拍照"}
              </div>
              <span style={{ fontSize: 11, color: "var(--color-neutral-600)", ...ellipsis }}>存入「{cur.name}」</span>
            </button>
          )}
          {items.map((r) => {
            const ai = seg.refs.indexOf(r.id);
            const added = isRef ? ai >= 0 : (slot === "first" ? seg.firstRes : seg.lastRes) === r.id;
            const blocked = isRef && !added && !!addRefBlock(seg, r, state.resources, subjects);
            return (
              <button key={r.id} onClick={() => pick(r)} style={{ ...tile, opacity: blocked ? 0.4 : 1 }}>
                <ResThumb r={r} icon={22} style={{ width: "100%", aspectRatio: "1", borderRadius: 10, outline: added ? "2.5px solid var(--color-accent)" : "none", outlineOffset: 2 }}>
                  <Badge text={TYPE_VIS[r.type].label} />
                  {added && <span style={{ position: "absolute", left: 5, top: 5, minWidth: 22, height: 22, padding: "0 6px", boxSizing: "border-box", borderRadius: 6, background: "var(--color-accent)", color: "var(--color-surface)", fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{isRef ? `@${ai + 1}` : "已选"}</span>}
                </ResThumb>
                <span style={{ fontSize: 12, ...ellipsis }}>{baseName(r.name)}</span>
              </button>
            );
          })}
        </div>
        {!items.length && <div style={{ padding: "24px 0", textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>{!cur ? "还没有资源包，先在「资源包」里新建一个" : isRef ? "这个资源包还没有素材" : "这个资源包没有图片"}</div>}
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void shoot(f); }} />
    </>
  );
}
