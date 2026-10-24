"use client";
import { useEffect, useRef, useState } from "react";
import type { VoiceCandidate } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../api";
import { useWb } from "../ctx";
import { AudioBars } from "../ui/AudioBars";
import { Dialog } from "../ui/Dialog";
import { Icon, Spinner } from "../ui/Icon";
import { Seg } from "../ui/Seg";
import { useAudio } from "../ui/useAudio";
import { VOICE_LANGS, type VoiceLang } from "./VoiceUploadDialog";

/** Design 2026-10-24: tags that add to (or take out of) the description. */
const TAGS: [string, string[]][] = [
  ["人物", ["少女", "青年女性", "青年男性", "中年男性", "中年女性", "老人"]],
  ["质感", ["清冷", "温暖", "沙哑", "低沉", "明亮", "气声"]],
  ["语气", ["克制", "紧张", "慵懒", "坚定", "俏皮"]],
  ["语速", ["语速偏慢", "语速适中", "语速偏快"]],
];
const DEFAULT_TEXT = "夜色压低了整座城市，雨声把所有脚步都藏了起来。";

export function toggleTag(desc: string, tag: string): string {
  if (desc.includes(tag)) return desc.replace(tag, "").replace(/，{2,}/g, "，").replace(/^，|，$/g, "");
  const d = desc.trim().replace(/[，,]$/, "");
  return d ? `${d}，${tag}` : tag;
}

type Status = { status: string; progress: number; error: string | null; candidates: VoiceCandidate[] };

/** AI 设计音色: Drama 3 makes three candidates from a description; the chosen one is saved as a 音色 of a pack. */
/** `role` / `videoId`: designed from a role's 设计 button; saving binds the 音色 to that role of the video. */
export function VoiceDesignDialog({ packId, text, role, videoId }: { packId?: string; text?: string; role?: string; videoId?: string }) {
  const { state, close, run, toast } = useWb();
  const audio = useAudio();
  const [desc, setDesc] = useState("");
  const [sample, setSample] = useState(text || DEFAULT_TEXT);
  const [lang, setLang] = useState<VoiceLang>("中文普通话");
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Status | null>(null);
  const [pick, setPick] = useState<VoiceCandidate["k"] | null>(null);
  const [name, setName] = useState(role ? `${role} · ` : "");
  const [pack, setPack] = useState(packId ?? state.packs[0]?.id ?? "");
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = !!jobId && (!job || job.status === "queued" || job.status === "running");
  const candidates = job?.status === "success" ? job.candidates : [];

  // Poll the job until its candidates are there (or it failed).
  useEffect(() => {
    if (!jobId) return;
    let live = true;
    const tick = async () => {
      const s = await api.get<Status>(`/api/voice-design/${jobId}`).catch(() => null);
      if (!live) return;
      if (s) setJob(s);
      if (s?.status === "success") setPick((p) => p ?? s.candidates[0]?.k ?? null);
      else if (s && (s.status === "error" || s.status === "cancelled")) toast(s.error ? `生成失败：${s.error}` : "已取消");
      else timer.current = setTimeout(tick, 1500);
    };
    void tick();
    return () => { live = false; if (timer.current) clearTimeout(timer.current); };
  }, [jobId, toast]);

  const generate = async () => {
    if (!desc.trim()) return toast("先描述想要的音色");
    if (!sample.trim()) return toast("请填写试听文本");
    audio.stop();
    setJob(null);
    setPick(null);
    const out = await run(api.post<{ job: { id: string } }>("/api/voice-design", { desc, text: sample, lang }));
    if (out) setJobId(out.job.id);
  };
  const save = async () => {
    if (!jobId || !pick) return;
    setSaving(true);
    const packName = state.packs.find((p) => p.id === pack)?.name ?? "";
    const bind = role && videoId ? { videoId, role } : undefined;
    const out = await run(api.post(`/api/voice-design/${jobId}/save`, { pick, name: name.trim().replace(/\s*·\s*$/, ""), packId: pack, bind }), `音色「${name.trim()}」已存入资源包「${packName}」${bind ? `，并绑定到「${role}」` : ""}`);
    setSaving(false);
    if (out) { audio.stop(); close(); }
  };
  const invalid = !pick || !name.trim() || !pack || busy || saving;
  return (
    <Dialog width={640} onClose={() => { audio.stop(); close(); }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>AI 设计音色</span>
        <button className="btn btn-ghost btn-icon" onClick={() => { audio.stop(); close(); }}><Icon name="x" /></button>
      </div>
      {role && videoId && <div style={{ fontSize: 13, color: "var(--color-neutral-700)", marginTop: -6 }}>为「{role}」设计音色，保存后自动绑定到当前视频的这个角色</div>}
      <div className="field"><label>音色描述</label>
        <textarea className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="例如：二十出头的女性，声音清冷偏低，带一点气声，说话克制、语速偏慢" style={{ minHeight: 72 }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
          {TAGS.map(([group, tags]) => (
            <div key={group} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span style={{ width: 30, flex: "none", fontSize: 11, color: "var(--color-neutral-600)" }}>{group}</span>
              {tags.map((t) => {
                const on = desc.includes(t);
                return (
                  <button key={t} onClick={() => setDesc((d) => toggleTag(d, t))}
                    style={{ padding: "2px 10px", borderRadius: 12, border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)", color: on ? "var(--color-accent-800)" : "var(--color-neutral-800)", font: "inherit", fontSize: 12, cursor: "pointer" }}>
                    {t}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap", alignItems: "flex-end" }}>
        <div className="field" style={{ flex: "1 1 260px", margin: 0 }}><label>试听文本</label><input className="input" value={sample} onChange={(e) => setSample(e.target.value)} /></div>
        <div className="field" style={{ flex: "none", margin: 0 }}><label>语言</label>
          <Seg<VoiceLang> value={lang} onChange={setLang} options={VOICE_LANGS.map((v) => ({ value: v, label: v }))} />
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button className="btn btn-secondary" onClick={() => void generate()} disabled={busy}><Icon name="sparkle" />{busy ? "生成中…" : candidates.length ? "重新生成" : "生成 3 个候选"}</button>
        {busy && <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--color-accent-700)" }}><Spinner size={14} />按描述生成候选音色…{job?.progress ? ` ${Math.round(job.progress)}%` : "（首次需加载模型，约 1 分钟）"}</span>}
      </div>
      {candidates.length > 0 && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {candidates.map((c) => {
              const on = pick === c.k, id = `${jobId}_${c.k}`, playing = audio.playingId === id;
              return (
                <div key={c.k} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 7, border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
                  <button onClick={() => setPick(c.k)} style={{ display: "flex", alignItems: "center", gap: 10, flex: "none", width: 150, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                    <span style={{ width: 16, height: 16, flex: "none", borderRadius: "50%", border: "1.5px solid var(--color-accent)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: on ? "var(--color-accent)" : "transparent" }} />
                    </span>
                    <span style={{ display: "flex", flexDirection: "column" }}>
                      <span style={{ fontSize: 13, fontWeight: 600 }}>候选 {c.k}</span>
                      <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{c.note}</span>
                    </span>
                  </button>
                  <button className="btn btn-secondary btn-icon" onClick={() => audio.toggle(id, fileUrl(c.file))} style={{ width: 30, height: 30, flex: "none" }}><Icon name={playing ? "pause" : "play"} size={14} /></button>
                  <AudioBars peaks={c.peaks} progress={playing ? audio.progress : 0} height={22} gap={2} />
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap" }}>
            <div className="field" style={{ flex: "1 1 220px", margin: 0 }}><label>音色名称</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：追兵 · 低沉男声" /></div>
            <div className="field" style={{ flex: "1 1 180px", margin: 0 }}><label>保存到资源包</label>
              <select className="input" value={pack} onChange={(e) => setPack(e.target.value)}>
                {state.packs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          </div>
        </>
      )}
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={() => { audio.stop(); close(); }}>取消</button>
        <button className="btn btn-primary" onClick={() => void save()} disabled={invalid}>{saving ? "保存中…" : role && videoId ? `保存并绑定「${role}」` : "保存到音色库"}</button>
      </div>
    </Dialog>
  );
}
