"use client";
import { clock } from "@/lib/dims";
import type { Resource } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../../api";
import { segIndex, segSubjects, voiceShort } from "../../vm";
import { MIcon } from "../MIcon";
import { videoSegs, voiceFull } from "../mvm";
import { useM } from "../shell";
import { DANGER, SheetHead } from "../ui";

const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
const shortName = (n: string) => baseName(n).replace(/_.*$/, "");
const banner: React.CSSProperties = { flex: "none", margin: "0 16px 10px", display: "flex", gap: 6, padding: "9px 12px", borderRadius: 10, fontSize: 12, lineHeight: 1.5 };

/**
 * 选择音色 (design vs, closures 04 / 05): every 音色 grouped by pack, with 试听 and 补写描述; 录制 / 上传 / AI 设计
 * (round 3) make a new one in the picture's pack and bind it to this picture, and closing them comes back here;
 * 移除音色 can be undone. 音色 only come from packs.
 */
export function VoiceSheet({ segId, resId }: { segId: string; resId: string }) {
  const m = useM();
  const { state } = m;
  const seg = state.segments.find((s) => s.id === segId);
  const pic = state.resources.find((r) => r.id === resId);
  if (!seg || !pic) return null;
  const cur = seg.refVoice[resId];
  const curGone = !!cur && !state.resources.some((r) => r.id === cur && r.type === "voice");
  const full = voiceFull(seg, resId, state.resources, segSubjects(seg, state.subjects).length);
  const at = `@${seg.refs.indexOf(resId) + 1}`;
  const label = shortName(pic.name);
  const voices = state.resources.filter((r) => r.type === "voice" && r.status === "ready" && !m.hidden.has(r.id));
  const groups = state.packs.map((p) => ({ p, items: voices.filter((v) => v.packId === p.id) })).filter((g) => g.items.length);
  const pack = state.packs.find((p) => p.id === pic.packId);
  const setVoices = (map: Record<string, string>) => m.run(api.patch(`/api/segments/${segId}`, { refVoice: map }));
  const choose = async (v: Resource) => {
    if (full) return m.toast("音频位已满，先移除一段音频素材");
    m.closeSheet();
    if (await setVoices({ ...seg.refVoice, [resId]: v.id })) m.toast(`${at} ${label} 的音色 → ${voiceShort(v.name)}`);
  };
  const unbind = async () => {
    const old = seg.refVoice;
    const next = { ...old };
    delete next[resId];
    m.closeSheet();
    if (await setVoices(next)) m.toast(`已移除 ${at} 的音色 · 改为 H3 自动配音`, { label: "撤销", fn: () => void setVoices(old) });
  };
  const goPacks = () => {
    const index = videoSegs(state.segments, seg.videoId).findIndex((s) => s.id === segId);
    m.setReturnTo({ segId, resId, at, label, videoId: seg.videoId, segLabel: `${segIndex(index)} ${seg.name}` });
    m.go(`/mobile/packs/${pic.packId}?type=voice`);
  };
  return (
    <>
      <SheetHead title="选择音色" sub={<><b style={{ color: "var(--color-accent-700)" }}>{at}</b> {baseName(pic.name)} · 本片段的音频引用</>} onClose={m.closeSheet} />
      {curGone && <div style={{ ...banner, background: `color-mix(in srgb,${DANGER} 10%,transparent)`, color: DANGER }}><span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="warn" size={13} /></span>原音色已从资源包删除。重新选择前，这个人物由 H3 自动配音。</div>}
      {full && <div style={{ ...banner, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)" }}><span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="info" size={14} /></span>{full}</div>}
      <div className="m-scroll" style={{ padding: "0 16px 8px", display: "flex", flexDirection: "column", gap: 8 }}>
        {groups.map(({ p, items }) => (
          <div key={p.id} style={{ display: "contents" }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: "var(--color-neutral-600)", padding: "6px 2px 0" }}>{p.name}</span>
            {items.map((v) => {
              const isCur = cur === v.id;
              return (
                <div key={v.id} role="button" tabIndex={0} aria-label={`选用 ${v.name}`} onClick={() => void choose(v)}
                  style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 64, padding: "10px 12px", borderRadius: 12, border: `1.5px solid ${isCur ? "var(--color-accent)" : "transparent"}`, background: isCur ? "var(--color-accent-100)" : "var(--color-surface)", opacity: full && !isCur ? 0.5 : 1, cursor: "pointer" }}>
                  <button onClick={(e) => { e.stopPropagation(); m.player.toggle(v.id, fileUrl(v.file)); }} aria-label="试听" style={{ flex: "none", width: 44, height: 44, borderRadius: "50%", border: 0, background: "var(--color-accent-100)", color: "var(--color-accent-800)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                    <MIcon name={m.player.playingId === v.id ? "pause" : "play"} size={16} />
                  </button>
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontWeight: 800, fontSize: 15 }}>{v.name}</span>
                    <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{[v.meta.lang, v.durationSec ? clock(v.durationSec) : null].filter(Boolean).join(" · ")}</span>
                    {v.description.trim() ? (
                      <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--color-neutral-700)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{v.description}</span>
                    ) : (
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, color: DANGER }}><MIcon name="warn" size={13} />缺音色描述，贴近度会下降</span>
                        <button onClick={(e) => { e.stopPropagation(); m.openSheet({ k: "preview", resId: v.id, back: { k: "voice", segId, resId } }); }}
                          style={{ height: 30, padding: "0 10px", borderRadius: 15, border: `1px solid ${DANGER}`, background: "none", font: "inherit", fontSize: 12, fontWeight: 800, color: DANGER, cursor: "pointer" }}>补写描述</button>
                      </div>
                    )}
                  </div>
                  {isCur && <span style={{ flex: "none", color: "var(--color-accent)" }}><MIcon name="check" size={22} w={2} /></span>}
                </div>
              );
            })}
          </div>
        ))}
        {!groups.length && <div style={{ padding: "18px 0", textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>还没有音色，录一段吧</div>}
      </div>
      <div style={{ flex: "none", display: "flex", flexDirection: "column", gap: 10, padding: "12px 16px 6px", borderTop: "1px solid var(--color-divider)" }}>
        {!full && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8 }}>
            {([["record", "录制", "mic"], ["vupload", "上传", "upload"], ["vdesign", "AI 设计", "sparkle"]] as const).map(([k, l, icon]) => (
              <button key={k} className="btn btn-secondary" onClick={() => m.openSheet({ k, packId: pic.packId, bind: { segId, resId, at, label }, back: { k: "voice", segId, resId } })}
                style={{ minHeight: 46, justifyContent: "center", fontSize: 14, gap: 5, padding: "0 6px" }}><MIcon name={icon} size={16} />{l}</button>
            ))}
          </div>
        )}
        {cur && <button className="btn btn-secondary" onClick={() => void unbind()} style={{ minHeight: 44, justifyContent: "center", fontSize: 15 }}>移除音色</button>}
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 2, fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>
          <span>音色只来自资源包；新建的存入「{pack?.name ?? ""}」。管理全部音色去</span>
          <button onClick={goPacks} className="m-link" style={{ height: 32, padding: "0 2px", fontSize: 12, fontWeight: 800 }}>「资源包」</button>
        </div>
      </div>
    </>
  );
}
