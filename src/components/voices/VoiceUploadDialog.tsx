"use client";
import { useRef, useState } from "react";
import { clock } from "@/lib/dims";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Seg } from "../ui/Seg";

/** 音色 languages: synthesis speaks 粤语 voices with Ming's Cantonese task, which the transcript alone cannot tell. */
export const VOICE_LANGS = ["中文普通话", "粤语", "English"] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number];
export const guessLang = (text: string): VoiceLang => (/[㐀-鿿]/.test(text) || !text.trim() ? "中文普通话" : "English");

/** 上传音色到「资源包」 (design 2026-10-24): a reference clip and its exact transcript, saved as a 音色 resource. */
export function VoiceUploadDialog({ packId }: { packId: string }) {
  const { state, close, run } = useWb();
  const pack = state.packs.find((p) => p.id === packId);
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [lang, setLang] = useState<VoiceLang | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dur, setDur] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const choose = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setDur(null);
    const url = URL.createObjectURL(f);
    const a = new Audio(url);
    a.onloadedmetadata = () => { setDur(a.duration); URL.revokeObjectURL(url); };
    a.onerror = () => { setDur(-1); URL.revokeObjectURL(url); };
  };
  const shownLang = lang ?? guessLang(text);
  const invalid = !name.trim() || !text.trim() || !file || busy;
  const save = async () => {
    if (!file) return;
    setBusy(true);
    const out = await run(api.upload(file).then((up) => api.post(`/api/packs/${packId}/voices`, { ...up, name, text, lang: shownLang })), `音色已保存到「${pack?.name ?? "资源包"}」`);
    setBusy(false);
    if (out) close();
  };
  const label = file ? `${file.name}${dur && dur > 0 ? ` · ${clock(dur)}` : ""} · 点击更换` : "选择或拖入 WAV / MP3";
  return (
    <Dialog width={560} onClose={close}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>上传音色到「{pack?.name}」</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div className="field"><label>音色名称</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：阿离 · 清冷女声" /></div>
      <div className="field"><label>参考语音（清晰对话，3–10 秒最佳）</label>
        <input ref={input} type="file" accept=".wav,.mp3,.m4a,.flac" hidden onChange={(e) => choose(e.target.files?.[0])} />
        <button onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}
          style={{ width: "100%", border: "1.5px dashed var(--color-neutral-400)", borderRadius: 8, background: "var(--color-neutral-100)", padding: "var(--space-4)", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, font: "inherit", fontSize: 13, color: "var(--color-neutral-700)", cursor: "pointer" }}>
          <Icon name="mic" />{label}
        </button>
      </div>
      <div className="field"><label>语音对应文字（需与音频逐字一致）</label><textarea className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="逐字填写参考语音中说的内容" /></div>
      <div className="field"><label>语言</label>
        <Seg<VoiceLang> value={shownLang} onChange={setLang} options={VOICE_LANGS.map((v) => ({ value: v, label: v }))} />
      </div>
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={save} disabled={invalid}>{busy ? "保存中…" : "保存音色"}</button>
      </div>
    </Dialog>
  );
}
