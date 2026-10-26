"use client";
import { useEffect, useRef, useState } from "react";
import type { Job, Resource } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../../api";
import { resampleBars } from "../../vm";
import { MIcon, Spin } from "../MIcon";
import { Note, Rows, Section, SelectRow, SheetFoot } from "../rows";
import { useM, type Bind } from "../shell";
import { designKey, voiceIssue, voiceName, VOICE_LANGS } from "../tools-vm";
import { DANGER, MSeg, SheetHead, useOnce } from "../ui";
import { useVoiceSaved } from "../voice-saved";
import { REC_TEXT, VoiceTagRows } from "../VoiceTagRows";

type Cand = { k: "A" | "B" | "C"; note: string; file: string; durationSec: number; peaks: number[] };
const area: React.CSSProperties = { width: "100%", boxSizing: "border-box", padding: "10px 12px", font: "inherit", fontSize: 15, lineHeight: 1.5, resize: "vertical" };

/**
 * AI 设计音色 (design 21, vz): describe the voice, generate 3 candidates (Drama 3 on ComfyUI), listen, pick one, name it
 * and save it into a pack; from a segment saving also binds it (保存并使用). Changing the description, text or language
 * after generating marks the candidates as made for the old settings (closure 08).
 */
export function VoiceDesignSheet({ packId, bind }: { packId: string; bind?: Bind }) {
  const m = useM();
  const { state } = m;
  const { saved, canBind } = useVoiceSaved();
  const [desc, setDesc] = useState("");
  const [text, setText] = useState(REC_TEXT);
  const [lang, setLang] = useState<(typeof VOICE_LANGS)[number]>("中文普通话");
  const [name, setName] = useState(bind ? `${bind.label} · ` : "");
  const [pack, setPack] = useState(packId);
  const [job, setJob] = useState<{ id: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [cands, setCands] = useState<Cand[] | null>(null);
  const [pick, setPick] = useState<Cand["k"] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useOnce();
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const packs = state.packs.filter((p) => !m.hidden.has(p.id));
  const target = packs.find((p) => p.id === pack) ?? packs[0];
  const poll = (id: string) => {
    timer.current = setTimeout(async () => {
      try {
        const r = await api.get<{ status: string; error: string | null; candidates: Cand[] }>(`/api/voice-design/${id}`);
        if (r.status === "success") {
          setCands(r.candidates);
          setPick("A");
          setBusy(false);
        } else if (r.status === "error" || r.status === "cancelled") {
          setBusy(false);
          m.toast(r.error ? `生成失败：${r.error}` : "生成已终止");
        } else poll(id);
      } catch (e) {
        setBusy(false);
        m.toast((e as Error).message);
      }
    }, 1500);
  };
  const gen = async () => {
    if (busy) return;
    if (!desc.trim()) return m.toast("先描述想要的音色");
    if (!text.trim()) return m.toast("请填写试听文本");
    setBusy(true);
    setCands(null);
    setPick(null);
    try {
      const { job: j } = await api.post<{ job: Job }>("/api/voice-design", { desc: desc.trim(), text: text.trim(), lang });
      setJob({ id: j.id, key: designKey(desc, text, lang) });
      poll(j.id);
    } catch (e) {
      setBusy(false);
      m.toast((e as Error).message);
    }
  };
  const issue = voiceIssue({ kind: "design", desc, name, cands: !!cands, pick });
  const save = async () => {
    if (issue || !job || !pick || !target) return;
    const b = bind && canBind(bind) ? { segmentId: bind.segId, resId: bind.resId } : undefined;
    const out = await m.run(api.post<{ resource: Resource }>(`/api/voice-design/${job.id}/save`, { pick, name: voiceName(name), packId: target.id, desc: desc.trim(), ...(b ? { bind: b } : {}) }));
    if (out) await saved(out.resource, target.name, bind, !!b);
  };
  const stale = !!cands && !!job && job.key !== designKey(desc, text, lang);
  return (
    <>
      <SheetHead title="AI 设计音色" sub={bind ? `保存后直接用作 ${bind.at} ${bind.label} 的音色` : "描述想要的声音，生成 3 个候选试听后保存"} onClose={m.closeSheet} />
      <div className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 16 }}>
        <Section title="音色描述 · 必填 · 会写进 H3 提示词">
          <textarea className="m-field" aria-label="音色描述" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="写清性别、年龄、音高、质感和说话习惯" style={{ ...area, minHeight: 84, ...(!desc.trim() && cands ? { borderColor: DANGER } : {}) }} />
          <VoiceTagRows desc={desc} onChange={setDesc} />
        </Section>
        <Section title="试听文本">
          <textarea className="m-field" aria-label="试听文本" value={text} onChange={(e) => setText(e.target.value)} placeholder="用这段话试听候选音色" style={{ ...area, minHeight: 64 }} />
        </Section>
        <Section title="语言"><MSeg value={lang} onChange={setLang} options={VOICE_LANGS.map((l) => ({ value: l, label: l }))} /></Section>
        <button className="btn btn-secondary" onClick={() => void gen()} disabled={busy} style={{ minHeight: 48, justifyContent: "center", fontSize: 15, gap: 6 }}>
          {busy ? <Spin size={16} /> : <MIcon name="sparkle" size={16} />}{busy ? "生成中…" : cands ? "重新生成 3 个候选" : "生成 3 个候选"}
        </button>
        {stale && <Note>描述、试听文本或语言改过了，候选仍是按之前的设置生成的。建议重新生成；直接保存会使用新的描述。</Note>}
        {cands && !busy && (
          <>
            <Section title="候选 · 试听后选一个">
              {cands.map((c) => {
                const on = pick === c.k;
                const id = `cand:${job?.id}:${c.k}`;
                const playing = m.player.playingId === id;
                const bars = resampleBars(c.peaks, 24);
                return (
                  <div key={c.k} role="radio" aria-checked={on} tabIndex={0} onClick={() => setPick(c.k)} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 60, padding: "8px 12px", borderRadius: 12, border: `1.5px solid ${on ? "var(--color-accent)" : "transparent"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)", cursor: "pointer" }}>
                    <button onClick={(e) => { e.stopPropagation(); m.player.toggle(id, fileUrl(c.file)); }} aria-label={`试听候选 ${c.k}`} style={{ flex: "none", width: 44, height: 44, borderRadius: "50%", border: 0, background: "var(--color-accent-100)", color: "var(--color-accent-800)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name={playing ? "pause" : "play"} size={16} /></button>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                      <span style={{ fontSize: 14, fontWeight: 800 }}>候选 {c.k} <span style={{ fontWeight: 500, color: "var(--color-neutral-600)" }}>· {c.note}</span></span>
                      <div style={{ display: "flex", alignItems: "center", gap: 2, height: 16 }}>
                        {bars.map((h, i) => <span key={i} style={{ flex: 1, height: `${Math.round(22 + h * 70)}%`, borderRadius: 1, background: playing && i / bars.length <= m.player.progress ? "var(--color-accent)" : "var(--color-neutral-500)" }} />)}
                      </div>
                    </div>
                    {on && <span style={{ flex: "none", color: "var(--color-accent)" }}><MIcon name="check" size={22} w={2} /></span>}
                  </div>
                );
              })}
            </Section>
            <Section title="名称">
              <input className="m-field" aria-label="音色名称" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：追兵 · 低沉男声" style={{ width: "100%", minHeight: 46, padding: "0 12px", fontSize: 16 }} />
            </Section>
            <Rows><SelectRow label="存入资源包" value={target?.id ?? ""} options={packs.map((p) => ({ v: p.id, l: p.name }))} onChange={setPack} /></Rows>
          </>
        )}
      </div>
      <SheetFoot line={issue ?? undefined}>
        <button className="btn btn-primary" onClick={() => void saving.once(save)} disabled={!!issue || saving.busy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16 }}>{bind ? "保存并使用" : "保存音色"}</button>
      </SheetFoot>
    </>
  );
}
