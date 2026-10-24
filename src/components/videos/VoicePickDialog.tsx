"use client";
import type { Segment } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { useAudio } from "../ui/useAudio";
import { segVoices, voiceDescThin } from "../vm";

const WARN = "var(--color-danger,#b4443c)";

/**
 * 为「@N 图片」选择音色 (design 2026-10-25): the 音色 this picture's person speaks with, in this segment only (复制片段
 * copies it). Each 音色 can be heard, and shows its 音色描述 — without one, H3 follows the voice less closely.
 */
export function VoicePickDialog({ seg, resId, onClose }: { seg: Segment; resId: string; onClose: () => void }) {
  const { state, run, toast } = useWb();
  const audio = useAudio();
  const pic = state.resources.find((r) => r.id === resId);
  const at = `@${seg.refs.indexOf(resId) + 1}`;
  const cur = seg.refVoice[resId];
  const rv = segVoices(seg, state.resources);
  // A picture without a 音色 yet needs a free audio slot (H3: 3 audio, 9 references).
  const full = !rv.states[resId] && (rv.audioCount >= 3 || rv.total >= 9);
  const voices = state.resources.filter((r) => r.type === "voice" && r.status === "ready");
  const packName = (id: string) => state.packs.find((p) => p.id === id)?.name ?? "";
  const close = () => { audio.stop(); onClose(); };
  const set = async (voiceId: string | null, done: string) => {
    const refVoice = { ...seg.refVoice };
    if (voiceId) refVoice[resId] = voiceId;
    else delete refVoice[resId];
    if (await run(api.patch(`/api/segments/${seg.id}`, { refVoice }), done)) close();
  };
  const pick = (id: string, name: string) => (full ? toast("音频位已满，先移除一段音频素材") : void set(id, `${at} 的音色 → ${name}`));
  return (
    <Dialog width={560} onClose={close}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>为「{at} {(pic?.name ?? "").replace(/\.[^.]+$/, "")}」选择音色</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ fontSize: 13, color: "var(--color-neutral-700)", marginTop: -6 }}>用作这张图片里人物的声音 · 只作用于本片段，复制片段时一并复制</div>
      {cur && !voices.some((v) => v.id === cur) && <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: WARN }}><Icon name="warn" size={14} />原来选择的音色已从资源包删除，请重新选择。</div>}
      {full && <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: WARN }}><Icon name="warn" size={14} />{rv.audioCount >= 3 ? "本片段音频位已满（3 段），先移除一段音频素材再选择音色。" : "本片段引用已满（9 个），先移除一个素材再选择音色。"}</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: "50vh", overflow: "auto" }}>
        {!voices.length && <div style={{ padding: "20px 0", textAlign: "center", fontSize: 13, color: "var(--color-neutral-600)" }}>还没有音色。到「资源包」上传音色或 AI 设计音色。</div>}
        {voices.map((v) => {
          const isCur = cur === v.id;
          const desc = v.description.trim();
          return (
            <div key={v.id} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 10px", borderRadius: 7, border: `1px solid ${isCur ? "var(--color-accent)" : "var(--color-divider)"}`, background: isCur ? "var(--color-accent-100)" : "var(--color-surface)" }}>
              <button className="btn btn-secondary btn-icon" onClick={() => audio.toggle(v.id, fileUrl(v.file))} title="试听" style={{ width: 30, height: 30, flex: "none" }}><Icon name={audio.playingId === v.id ? "pause" : "play"} size={14} /></button>
              <button onClick={() => pick(v.id, v.name)} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <b style={{ fontSize: 13 }}>{v.name}</b>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{packName(v.packId)}{v.meta.lang ? ` · ${v.meta.lang}` : ""}</span>
                  {isCur && <span className="tag tag-accent">当前</span>}
                </span>
                {desc ? <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--color-neutral-700)" }}>{desc}{voiceDescThin(desc) && <span style={{ marginLeft: 6, fontSize: 11, color: WARN }}>· 描述太简略</span>}</span>
                  : <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: WARN }}><Icon name="warn" size={12} />缺音色描述 · 绑定后效果会变差</span>}
              </button>
            </div>
          );
        })}
      </div>
      <div className="dialog-actions" style={{ alignItems: "center" }}>
        <span style={{ flex: 1, fontSize: 12, color: "var(--color-neutral-600)" }}>音色来自资源包。需要新音色请到「资源包」上传或 AI 设计。</span>
        {cur && <button className="btn btn-ghost" onClick={() => void set(null, `已移除 ${at} 的音色`)}>移除音色</button>}
        <button className="btn btn-secondary" onClick={close}>关闭</button>
      </div>
    </Dialog>
  );
}
