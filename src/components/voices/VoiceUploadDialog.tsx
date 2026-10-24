"use client";
import { useRef, useState } from "react";
import { clock } from "@/lib/dims";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { VoiceDescHint, VoiceTags } from "./VoiceTags";

export const VOICE_LANGS = ["中文普通话", "粤语", "English"] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number];

/**
 * 上传音色到「资源包」 (design 2026-10-25): a reference clip and its 音色描述, saved as a 音色 resource. H3 follows
 * the description and the clip together, so the description is required; the transcript is optional.
 */
export function VoiceUploadDialog({ packId }: { packId: string }) {
  const { state, close, run } = useWb();
  const pack = state.packs.find((p) => p.id === packId);
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [text, setText] = useState("");
  const [lang, setLang] = useState<VoiceLang>("中文普通话");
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
  const invalid = !name.trim() || !desc.trim() || !file || busy;
  const save = async () => {
    if (!file) return;
    setBusy(true);
    const out = await run(api.upload(file).then((up) => api.post(`/api/packs/${packId}/voices`, { ...up, name, desc, text, lang })), `音色已保存到「${pack?.name ?? "资源包"}」`);
    setBusy(false);
    if (out) close();
  };
  const label = file ? `${file.name}${dur && dur > 0 ? ` · ${clock(dur)}` : ""} · 点击更换` : "选择或拖入 WAV / MP3";
  return (
    <Dialog width={600} onClose={close}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>上传音色到「{pack?.name}」</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap" }}>
        <div className="field" style={{ flex: "1 1 240px", margin: 0 }}><label>音色名称</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：阿离 · 清冷女声" /></div>
        <div className="field" style={{ flex: "0 0 150px", margin: 0 }}><label>语言</label>
          <select className="input" value={lang} onChange={(e) => setLang(e.target.value as VoiceLang)}>{VOICE_LANGS.map((v) => <option key={v} value={v}>{v}</option>)}</select>
        </div>
      </div>
      <div className="field"><label>参考音频 · 清晰的单人说话，5–15 秒</label>
        <input ref={input} type="file" accept=".wav,.mp3,.m4a,.flac" hidden onChange={(e) => choose(e.target.files?.[0])} />
        <button onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}
          style={{ width: "100%", border: "1.5px dashed var(--color-neutral-400)", borderRadius: 8, background: "var(--color-neutral-100)", padding: "var(--space-4)", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, font: "inherit", fontSize: 13, color: "var(--color-neutral-700)", cursor: "pointer" }}>
          <Icon name="mic" />{label}
        </button>
      </div>
      <div className="field"><label>音色描述 <span style={{ color: "var(--color-danger,#b4443c)" }}>*</span> · 会写进 H3 提示词</label>
        <textarea className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="写清性别、年龄、音高、质感和说话习惯，例如：七十多岁的老爷爷，声音非常低沉沙哑，语速缓慢，带着气声" style={{ minHeight: 72 }} />
        <VoiceTags desc={desc} onChange={setDesc} />
        <VoiceDescHint desc={desc} style={{ marginTop: 6 }} />
        {!desc.trim() && <span style={{ display: "block", marginTop: 6, fontSize: 11, color: "var(--color-danger,#b4443c)" }}>必填 · 描述为空时不能保存。H3 靠描述 + 音频一起贴近音色，只给音频效果会变差。</span>}
      </div>
      <div className="field"><label>逐字文本 · 可选</label><textarea className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="参考音频里说的内容。音色引用不需要，可以留空" style={{ minHeight: 52 }} /></div>
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={save} disabled={invalid}>{busy ? "保存中…" : "保存音色"}</button>
      </div>
    </Dialog>
  );
}
