"use client";
import { useState } from "react";
import { EMOTIONS, PACE_TEMPO, PACES } from "@/lib/dialogue";
import { estimateSpeechSec } from "@/lib/tts-script";
import type { DialogueLine, Emotion, Pace, Segment, Video, VoiceSrc } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../api";
import { useWb } from "../ctx";
import { AudioChip } from "../ui/AudioChip";
import { EditableText } from "../ui/EditableText";
import { Icon } from "../ui/Icon";
import { Seg, type SegOption } from "../ui/Seg";
import { useAudio } from "../ui/useAudio";

const PREF = "h3v.rwDlg";
/** 改写时自动抽离对白 (design 2026-10-24): on unless turned off; remembered per browser. */
export function useAutoExtract(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem(PREF) !== "0"; } catch { return true; }
  });
  return [on, (v: boolean) => { setOn(v); try { localStorage.setItem(PREF, v ? "1" : "0"); } catch { /* private mode */ } }];
}

const lineId = () => `dl_${Math.random().toString(16).slice(2, 12)}`;
/** A line's length once spoken at its 语速. */
const lineSec = (l: DialogueLine) => Math.round((estimateSpeechSec(l.text) / PACE_TEMPO[l.pace ?? "正常"]) * 10) / 10;
const TONE_TITLE = { ai: "AI 改写按场景标注，可修改", user: "已手动设置，AI 改写不会覆盖" };

const SRC_OPTS: SegOption<VoiceSrc>[] = [
  { value: "tts", label: "TTS 配音", title: "用绑定的角色音色合成对白音频，口型同步" },
  { value: "native", label: "视频原生语音", title: "由视频模型在生成画面时直接生成人声" },
];
/** 对白来源 (design 2026-10-24): the dubbing, or H3 voicing the lines itself. */
export function VoiceSrcSeg({ seg }: { seg: Segment }) {
  const { run } = useWb();
  const pick = (v: VoiceSrc) => {
    if (v !== seg.voiceSrc) void run(api.patch(`/api/segments/${seg.id}`, { voiceSrc: v }), v === "native" ? "已改为视频原生语音 · 重新 AI 改写后提示词会保留台词" : "已改为 TTS 配音");
  };
  return <Seg<VoiceSrc> small value={seg.voiceSrc} onChange={pick} options={SRC_OPTS} />;
}

/**
 * 对白 · TTS in the AI 改写 dialog (design 2026-10-24): the segment's lines (role, words), each role's 音色 for the whole
 * video (bound, played, or designed with AI), and 合成对白 into the video's pack.
 */
export function DialoguePanel({ seg, video, auto, setAuto }: { seg: Segment; video: Video; auto: boolean; setAuto: (on: boolean) => void }) {
  const { state, run, toast, open } = useWb();
  const audio = useAudio();
  const [busy, setBusy] = useState(false);
  const lines = seg.dlg;
  const voices = state.resources.filter((r) => r.type === "voice" && r.status === "ready");
  const packName = (id: string) => state.packs.find((p) => p.id === id)?.name ?? "";
  const voiceOf = (who: string) => voices.find((v) => v.id === video.voiceBind[who]);
  const roles = [...new Set(lines.map((l) => l.who.trim()).filter(Boolean))];
  const unbound = roles.filter((r) => !voiceOf(r));
  const empty = lines.some((l) => !l.text.trim() || !l.who.trim());
  const total = Math.round(lines.reduce((a, l) => a + lineSec(l), 0));
  const pack = state.packs.find((p) => video.packIds.includes(p.id));
  const dub = seg.dlgRes ? state.resources.find((r) => r.id === seg.dlgRes) : undefined;
  const native = seg.voiceSrc === "native";

  const save = (next: DialogueLine[]) => run(api.patch(`/api/segments/${seg.id}`, { dlg: next }));
  // Set in the panel: AI 改写 leaves the line's 情绪 and 语速 alone from now on.
  const tone = (id: string, patch: { emo?: Emotion; pace?: Pace }) => save(lines.map((x) => (x.id === id ? { ...x, ...patch, by: "user" as const } : x)));
  const bind = (who: string, voiceId: string) => run(api.patch(`/api/videos/${video.id}`, { voiceBind: { [who]: voiceId || null } }));
  const extract = async () => {
    const out = await run(api.post<{ found: boolean; segment: Segment }>(`/api/segments/${seg.id}/dialogue/extract`));
    if (out) toast(out.found ? `已抽离 ${out.segment.dlg.length} 句对白` : "原始描述中没有找到带引号的台词");
  };
  const synth = async () => {
    setBusy(true);
    const out = await run(api.post(`/api/segments/${seg.id}/dialogue/synth`));
    setBusy(false);
    if (out) toast(`对白合成中 · ${lines.length} 句 → 「${pack?.name ?? ""}」${seg.mode === "ref" ? "，已加入片段引用" : "，生成时作为配音对口型"}`);
  };
  const note = unbound.length ? `「${unbound.join("」「")}」还没有绑定音色，可从音色库选择或 AI 设计`
    : empty ? "有空白台词"
    : !pack ? "视频还没有关联资源包，对白音频需要存进资源包"
    : seg.mode === "ref" ? `存入「${pack.name}」并加入本片段引用素材，用于口型同步` : `存入「${pack.name}」，生成时作为配音、按配音对口型`;
  const small = { minHeight: 32, padding: "4px 8px" } as const;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, borderRadius: 8, background: "var(--color-neutral-100)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 14 }}><Icon name="mic" />对白 · TTS</span>
        {lines.length > 0 && <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{lines.length} 句 · {roles.length} 个角色 · 约 {total}s</span>}
        <span style={{ flex: 1 }} />
        {lines.length > 0 && <VoiceSrcSeg seg={seg} />}
        <button onClick={() => setAuto(!auto)} style={{ display: "flex", alignItems: "center", gap: 6, padding: 0, border: 0, background: "none", font: "inherit", fontSize: 12, color: "var(--color-neutral-800)", cursor: "pointer" }}>
          <span style={{ width: 16, height: 16, borderRadius: 4, border: "1.5px solid var(--color-accent)", background: auto ? "var(--color-accent)" : "transparent", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>{auto && <Icon name="check" size={12} />}</span>
          改写时自动抽离对白
        </button>
        <button className="btn btn-ghost" onClick={() => void extract()} style={{ fontSize: 12, padding: "3px 8px", minHeight: 26 }}><Icon name="sparkle" size={13} />仅抽离对白</button>
      </div>
      {!lines.length ? (
        <div style={{ fontSize: 12, lineHeight: 1.6, color: "var(--color-neutral-700)" }}>
          原始描述中带引号的台词会被抽离为 TTS 对白（例如 阿离低声说：“别回头。”），视频提示词里只保留口型同步描述。
          <button className="btn btn-ghost" onClick={() => void save([{ id: lineId(), who: "旁白", text: "" }])} style={{ fontSize: 12, padding: "1px 6px", minHeight: 22 }}><Icon name="plus" size={12} />手动添加一句</button>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(380px,1fr))", gap: "var(--space-4)" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
            <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{native ? "台词 · 保留在视频提示词中" : "台词 · 按顺序合成为一条音频；情绪和语速由 AI 改写按场景标注，可修改"}</span>
            {lines.map((l, i) => (
              <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 16, flex: "none", fontSize: 11, color: "var(--color-neutral-600)", textAlign: "right" }}>{i + 1}</span>
                <EditableText value={l.who} onCommit={(who) => save(lines.map((x) => (x.id === l.id ? { ...x, who: who.trim() } : x)))} title="角色" className="input"
                  style={{ ...small, width: 76, flex: "none", fontSize: 12, fontWeight: 600 }} />
                <EditableText value={l.text} onCommit={(text) => save(lines.map((x) => (x.id === l.id ? { ...x, text } : x)))} placeholder="台词" className="input"
                  style={{ ...small, flex: 1, minWidth: 0, fontSize: 13 }} />
                {!native && (() => {
                  const yue = voiceOf(l.who.trim())?.meta.lang === "粤语";
                  const title = yue ? "粤语音色用方言合成，暂不支持情绪" : l.by ? TONE_TITLE[l.by] : "情绪";
                  return (
                    <select className="input" value={yue ? "中性" : l.emo ?? "中性"} disabled={yue} onChange={(e) => void tone(l.id, { emo: e.target.value as Emotion })} title={title}
                      style={{ width: 58, flex: "none", minHeight: 32, padding: "2px 4px", fontSize: 12, color: l.by === "ai" ? "var(--color-accent-800)" : undefined }}>
                      {EMOTIONS.map((e) => <option key={e} value={e}>{e}</option>)}
                    </select>
                  );
                })()}
                {!native && (
                  <select className="input" value={l.pace ?? "正常"} onChange={(e) => void tone(l.id, { pace: e.target.value as Pace })} title={l.by ? TONE_TITLE[l.by] : "语速"}
                    style={{ width: 50, flex: "none", minHeight: 32, padding: "2px 4px", fontSize: 12, color: l.by === "ai" ? "var(--color-accent-800)" : undefined }}>
                    {PACES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                )}
                <span style={{ width: 30, flex: "none", fontSize: 11, color: "var(--color-neutral-600)" }}>{lineSec(l)}s</span>
                <button className="btn btn-ghost btn-icon" onClick={() => void save(lines.filter((x) => x.id !== l.id))} title="删除这句" style={{ width: 28, height: 28 }}><Icon name="x" /></button>
              </div>
            ))}
            <button className="btn btn-ghost" onClick={() => void save([...lines, { id: lineId(), who: roles[0] ?? "旁白", text: "" }])} style={{ alignSelf: "flex-start", fontSize: 12, padding: "3px 8px", minHeight: 26 }}><Icon name="plus" size={12} />添加一句</button>
          </div>
          {native ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, padding: "10px 12px", borderRadius: 7, background: "var(--color-surface)", border: "1px solid var(--color-divider)", fontSize: 12, lineHeight: 1.6, color: "var(--color-neutral-800)", alignSelf: "start" }}>
              <span style={{ fontWeight: 600 }}>视频原生语音</span>
              <span>台词会保留在改写后的视频提示词中，由视频模型在生成画面时同步生成人声，不需要绑定音色或单独合成。</span>
              <span style={{ color: "var(--color-neutral-600)" }}>适合短句、环境中的喊叫；需要稳定的角色音色或较长对白时，建议用 TTS 配音。</span>
            </div>
          ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
            <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>角色音色 · 在「{video.name}」所有片段共享</span>
            {roles.map((r) => {
              const v = voiceOf(r);
              const playing = !!v && audio.playingId === v.id;
              const firstLine = lines.find((l) => l.who.trim() === r)?.text;
              return (
                <div key={r} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 7, background: "var(--color-surface)", border: `1px solid ${v ? "var(--color-divider)" : "var(--color-danger,#b4443c)"}` }}>
                  <span style={{ width: 24, height: 24, flex: "none", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 11, fontWeight: 700 }}>{r.slice(0, 1)}</span>
                  <span style={{ width: 52, flex: "none", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={r}>{r}</span>
                  <select className="input" value={v?.id ?? ""} onChange={(e) => void bind(r, e.target.value)} style={{ flex: 1, minWidth: 0, minHeight: 30, padding: "2px 8px", fontSize: 12 }}>
                    <option value="">未绑定 · 选择音色</option>
                    {voices.map((x) => <option key={x.id} value={x.id}>{x.name}（{packName(x.packId)}）</option>)}
                  </select>
                  {v ? (
                    <button className="btn btn-ghost btn-icon" onClick={() => audio.toggle(v.id, fileUrl(v.file))} title="试听音色" style={{ width: 28, height: 28 }}><Icon name={playing ? "pause" : "play"} size={14} /></button>
                  ) : (
                    <button className="btn btn-ghost" onClick={() => open({ kind: "voiceDesign", packId: video.packIds[0], text: firstLine, role: r, videoId: video.id })} title="按这个角色 AI 设计新音色"
                      style={{ fontSize: 12, padding: "2px 6px", minHeight: 28, whiteSpace: "nowrap" }}><Icon name="sparkle" size={12} />设计</button>
                  )}
                </div>
              );
            })}
            {dub && (
              // 预览 TTS 语音: the synthesized dialogue, played where it is made.
              <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 4, padding: "8px 10px", borderRadius: 7, background: "var(--color-surface)", border: "1px solid var(--color-divider)" }}>
                <span style={{ fontSize: 11, color: dub.status === "failed" ? "var(--color-danger,#b4443c)" : "var(--color-neutral-600)" }}>
                  {dub.status === "generating" ? "正在合成" : dub.status === "failed" ? "合成失败" : "已合成"} · {dub.name} · 存于「{packName(dub.packId)}」
                </span>
                {dub.status !== "failed" && <AudioChip res={dub} bars={32} />}
              </div>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
              <span style={{ flex: 1, minWidth: 140, fontSize: 11, lineHeight: 1.5, color: unbound.length || empty || !pack ? "var(--color-danger,#b4443c)" : "var(--color-neutral-700)" }}>
                {note}
              </span>
              <button className="btn btn-secondary" onClick={() => void synth()} disabled={busy || !lines.length || unbound.length > 0 || empty || !pack} style={{ fontSize: 12 }}>
                <Icon name="mic" />合成对白 · 约 {total}s
              </button>
            </div>
          </div>
          )}
        </div>
      )}
    </div>
  );
}
