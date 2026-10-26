"use client";
import { useEffect, useRef, useState } from "react";
import { clock } from "@/lib/dims";
import type { Resource } from "@/lib/types";
import { api } from "../../api";
import { MIcon } from "../MIcon";
import { Rows, Section, SelectRow, SheetFoot } from "../rows";
import { useM, type Bind } from "../shell";
import { voiceIssue, voiceName, VOICE_LANGS } from "../tools-vm";
import { DANGER, MSeg, SheetHead, useOnce } from "../ui";
import { useVoiceSaved } from "../voice-saved";
import { VoiceTagRows } from "../VoiceTagRows";

const area: React.CSSProperties = { width: "100%", boxSizing: "border-box", padding: "10px 12px", font: "inherit", fontSize: 15, lineHeight: 1.5, resize: "vertical" };

/**
 * 上传音色 (design 22, vu): a reference clip (WAV / MP3 / M4A, or what a phone records), its name, language, the
 * required 音色描述 (tags fill it in) and optionally what it says; from a segment saving also binds it.
 */
export function VoiceUploadSheet({ packId, bind }: { packId: string; bind?: Bind }) {
  const m = useM();
  const { state } = m;
  const { saved } = useVoiceSaved();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ f: File; url: string; sec: number | null } | null>(null);
  const [name, setName] = useState(bind ? `${bind.label} · ` : "");
  const [lang, setLang] = useState<(typeof VOICE_LANGS)[number]>("中文普通话");
  const [desc, setDesc] = useState("");
  const [text, setText] = useState("");
  const [pack, setPack] = useState(packId);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const saving = useOnce();
  // The clip's URL lives until another clip replaces it or the sheet goes (its length arriving keeps the same URL).
  const url = file?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => audio.current?.pause(), []);
  const packs = state.packs.filter((p) => !m.hidden.has(p.id));
  const target = packs.find((p) => p.id === pack) ?? packs[0];
  const choose = (f: File) => {
    const url = URL.createObjectURL(f);
    setFile({ f, url, sec: null });
    if (!voiceName(name)) setName("新音色 · ");
    const a = new Audio(url);
    a.onloadedmetadata = () => setFile((cur) => (cur?.url === url ? { ...cur, sec: Number.isFinite(a.duration) ? a.duration : null } : cur));
  };
  const play = () => {
    if (!file) return;
    if (playing) { audio.current?.pause(); setPlaying(false); return; }
    const a = new Audio(file.url);
    audio.current = a;
    a.onended = () => setPlaying(false);
    void a.play().then(() => setPlaying(true), () => setPlaying(false));
  };
  const issue = voiceIssue({ kind: "upload", desc, name, hasFile: !!file });
  const save = async () => {
    if (issue || !file || !target) return;
    try {
      const up = await api.upload(file.f);
      const { resource } = await api.post<{ resource: Resource }>(`/api/packs/${target.id}/voices`, { ...up, name: voiceName(name), desc: desc.trim(), lang, ...(text.trim() ? { text: text.trim() } : {}) });
      await saved(resource, target.name, bind);
    } catch (e) {
      await m.refresh();
      m.toast((e as Error).message);
    }
  };
  return (
    <>
      <SheetHead title="上传音色" sub={bind ? `保存后直接用作 ${bind.at} ${bind.label} 的音色` : "参考音频 + 音色描述，H3 靠两者一起贴近音色"} onClose={m.closeSheet} />
      <div className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 16 }}>
        {!file ? (
          <button onClick={() => input.current?.click()} style={{ minHeight: 96, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 12, border: "1.5px dashed var(--color-neutral-400)", background: "none", font: "inherit", color: "var(--color-accent-700)", cursor: "pointer" }}>
            <MIcon name="upload" size={18} /><span style={{ fontSize: 15, fontWeight: 800 }}>选择参考音频</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>清晰的单人说话，5–15 秒 · WAV / MP3 / M4A</span>
          </button>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 12, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)" }}>
            <button onClick={play} aria-label="试听" style={{ flex: "none", width: 44, height: 44, borderRadius: "50%", border: 0, background: "var(--color-accent-100)", color: "var(--color-accent-800)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name={playing ? "pause" : "play"} size={16} /></button>
            <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{file.f.name}{file.sec !== null ? ` · ${clock(file.sec)}` : ""}</span>
            <button className="m-link" onClick={() => input.current?.click()} style={{ flex: "none", height: 36, padding: "0 6px", fontSize: 13, fontWeight: 800 }}>更换</button>
          </div>
        )}
        <Section title="名称">
          <input className="m-field" aria-label="音色名称" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：老陈 · 沙哑中年" style={{ width: "100%", minHeight: 46, padding: "0 12px", fontSize: 16 }} />
        </Section>
        <Section title="语言"><MSeg value={lang} onChange={setLang} options={VOICE_LANGS.map((l) => ({ value: l, label: l }))} /></Section>
        <Section title="音色描述 · 必填 · 会写进 H3 提示词">
          <textarea className="m-field" aria-label="音色描述" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="写清性别、年龄、音高、质感和说话习惯" style={{ ...area, minHeight: 84, ...(file && !desc.trim() ? { borderColor: DANGER } : {}) }} />
          <VoiceTagRows desc={desc} onChange={setDesc} />
        </Section>
        <Section title="逐字文本 · 可选">
          <textarea className="m-field" aria-label="逐字文本" value={text} onChange={(e) => setText(e.target.value)} placeholder="参考音频里说的话，有助于贴近音色" style={{ ...area, minHeight: 60 }} />
        </Section>
        <Rows><SelectRow label="存入资源包" value={target?.id ?? ""} options={packs.map((p) => ({ v: p.id, l: p.name }))} onChange={setPack} /></Rows>
      </div>
      <SheetFoot line={issue ?? undefined}>
        <button className="btn btn-primary" onClick={() => void saving.once(save)} disabled={!!issue || saving.busy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16 }}>{saving.busy ? "保存中…" : bind ? "保存并使用" : "保存音色"}</button>
      </SheetFoot>
      <input ref={input} type="file" accept="audio/*,.wav,.mp3,.m4a,.flac" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) choose(f); }} />
    </>
  );
}
