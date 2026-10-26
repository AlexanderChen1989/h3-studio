"use client";
import { useEffect, useRef, useState } from "react";
import { clock } from "@/lib/dims";
import type { Resource } from "@/lib/types";
import { api } from "../../api";
import { segSubjects, segVoices } from "../../vm";
import { toggleTag } from "../../voices/VoiceTags";
import { MIcon } from "../MIcon";
import { voiceFull } from "../mvm";
import { useM, type Bind, type ReturnTo, type Sheet } from "../shell";
import { DANGER } from "../ui";

/** The line to read (design REC_TEXT); saved as the 音色's transcript when recorded on this page. */
const REC_TEXT = "夜色压低了整座城市，雨声把所有脚步都藏了起来。";
const TAGS: [string, string[]][] = [
  ["人物", ["少女", "青年女性", "青年男性", "中年男性", "中年女性", "老人", "儿童"]],
  ["质感", ["清冷", "温暖", "沙哑", "低沉", "明亮", "气声"]],
  ["语气", ["克制", "紧张", "慵懒", "坚定", "俏皮"]],
  ["语速", ["语速偏慢", "语速适中", "语速偏快"]],
];
const MIN_MS = 3000;
const BARS = 32;
/** getUserMedia and MediaRecorder need a secure context: HTTPS or localhost, not http://100.64.0.16. */
const canRecordHere = (): boolean => typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
/** Android Chrome records WebM Opus, iOS Safari MP4 / AAC (sent as .m4a); the server keeps WebM as WAV (Task 2). */
function recFormat(): { mime: string; ext: string } {
  if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) return { mime: "audio/webm;codecs=opus", ext: "webm" };
  if (MediaRecorder.isTypeSupported("audio/mp4")) return { mime: "audio/mp4", ext: "m4a" };
  return { mime: "", ext: "webm" };
}
type Clip = { blob: Blob; filename: string; ms: number | null; url: string; recorded: boolean };
type Rec = { mr: MediaRecorder; ctx: AudioContext; raf: number; tick: ReturnType<typeof setInterval>; t0: number; discard: boolean };
const label: React.CSSProperties = { fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" };
const round = (size: number): React.CSSProperties => ({ flex: "none", width: size, height: size, borderRadius: "50%", border: "1px solid var(--color-divider)", background: "var(--color-surface)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" });

/**
 * 录制音色 (design 08, closure 04): read a line — at least 3 s, waveform, replay, re-record — then a name and the
 * required 音色描述 (tags fill it in). Where the page may not use the microphone (plain HTTP) it offers the system
 * recorder or a file instead. From a segment (`bind`) the new 音色 becomes that picture's, unless the audio slots are
 * full. An unsaved recording asks before the sheet closes.
 */
export function RecordSheet({ packId, bind, back }: { packId: string; bind?: Bind; back?: Sheet }) {
  const m = useM();
  const { setGuard } = m;
  const live = canRecordHere();
  const [recording, setRecording] = useState(false);
  const [ms, setMs] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array(BARS).fill(0.1));
  const [clip, setClip] = useState<Clip | null>(null);
  const [name, setName] = useState(bind ? `${bind.label} · ` : "");
  const [desc, setDesc] = useState("");
  const [ask, setAsk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState(false);
  const rec = useRef<Rec | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const pack = m.state.packs.find((p) => p.id === packId);
  const cleanName = name.trim().replace(/\s*·\s*$/, "");

  const stop = (discard = false) => {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    r.discard = discard;
    cancelAnimationFrame(r.raf);
    clearInterval(r.tick);
    void r.ctx.close().catch(() => undefined);
    if (r.mr.state !== "inactive") r.mr.stop();
    setRecording(false);
  };
  useEffect(() => () => { stop(true); audio.current?.pause(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);
  // Closing with something recorded asks first (design rc.ask); a take shorter than 3 s is just dropped.
  const dirty = recording || !!clip;
  useEffect(() => {
    setGuard(dirty && !ask ? () => {
      if (rec.current && Date.now() - rec.current.t0 < MIN_MS) {
        stop(true);
        return false;
      }
      stop();
      setAsk(true);
      return true;
    } : null);
  }, [dirty, ask, setGuard]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setGuard(null), [setGuard]);

  const start = async () => {
    audio.current?.pause();
    setPlaying(false);
    setClip(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const { mime, ext } = recFormat();
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const t0 = Date.now();
      const r: Rec = { mr, ctx, raf: 0, tick: setInterval(() => setMs(Date.now() - t0), 200), t0, discard: false };
      let frame = 0;
      const draw = () => {
        if (++frame % 4 === 0) {
          an.getByteTimeDomainData(buf);
          let peak = 0;
          for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128);
          setBars((b) => [...b.slice(1), Math.min(1, 0.12 + peak * 1.8)]);
        }
        r.raf = requestAnimationFrame(draw);
      };
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const took = Date.now() - t0;
        if (r.discard) return;
        if (took < MIN_MS) {
          setMs(0);
          m.toast("录音太短，至少 3 秒");
          return;
        }
        const blob = new Blob(chunks, { type: mr.mimeType || mime || "audio/webm" });
        setClip({ blob, filename: `录音.${ext}`, ms: took, url: URL.createObjectURL(blob), recorded: true });
      };
      rec.current = r;
      mr.start(250);
      setMs(0);
      setRecording(true);
      r.raf = requestAnimationFrame(draw);
    } catch {
      m.toast("无法使用麦克风，请在浏览器设置里允许录音");
    }
  };
  const play = () => {
    if (!clip) return;
    if (playing) {
      audio.current?.pause();
      setPlaying(false);
      return;
    }
    const a = new Audio(clip.url);
    audio.current = a;
    a.onended = () => setPlaying(false);
    void a.play().then(() => setPlaying(true), () => setPlaying(false));
  };
  // From the pack page with 「返回片段」 pending (design returnTo): the toast offers to use the new 音色 there.
  const useFor = async (rt: ReturnTo, voice: Resource) => {
    const seg = m.latest().segments.find((x) => x.id === rt.segId);
    if (seg) await m.run(api.patch(`/api/segments/${rt.segId}`, { refVoice: { ...seg.refVoice, [rt.resId]: voice.id } }), `${rt.at} ${rt.label} 的音色 → ${voice.name}`);
    m.setReturnTo(null);
    m.go(`/mobile/v/${rt.videoId}/s/${rt.segId}`);
  };
  const save = async () => {
    if (!clip || !cleanName || !desc.trim() || saving) return;
    setSaving(true);
    try {
      const up = await api.upload(new File([clip.blob], clip.filename, { type: clip.blob.type }));
      const { resource } = await api.post<{ resource: Resource }>(`/api/packs/${packId}/voices`, { ...up, name: cleanName, desc: desc.trim(), ...(clip.recorded ? { text: REC_TEXT } : {}) });
      let bound = false;
      if (bind) {
        const s = (await m.refresh()) ?? m.latest();
        const seg = s.segments.find((x) => x.id === bind.segId);
        if (seg && (segVoices(seg, s.resources).states[bind.resId] || !voiceFull(seg, bind.resId, s.resources, segSubjects(seg, s.subjects).length))) {
          await api.patch(`/api/segments/${bind.segId}`, { refVoice: { ...seg.refVoice, [bind.resId]: resource.id } });
          bound = true;
        }
      }
      await m.refresh();
      setGuard(null);
      m.closeSheet();
      const rt = m.returnTo;
      if (bind) m.toast(bound ? `已录制「${resource.name}」并用作 ${bind.at} ${bind.label} 的音色` : `已存入「${pack?.name ?? ""}」 · 音频位已满，未绑定`);
      else m.toast(`音色「${resource.name}」已存入「${pack?.name ?? ""}」`, rt ? { label: `用于 ${rt.at} ${rt.label}`, fn: () => void useFor(rt, resource) } : undefined);
    } catch (e) {
      m.toast((e as Error).message);
    }
    setSaving(false);
  };
  const shown = clip?.ms ?? ms;
  return (
    <>
      <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 10, padding: "4px 8px 6px 16px" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontWeight: 800, fontSize: 19 }}>录制音色</span>
          <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>存入「{pack?.name ?? ""}」</span>
          {bind && <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-accent-700)" }}>保存后直接用作 {bind.at} {bind.label} 的音色</span>}
        </div>
        <button onClick={m.closeSheet} aria-label="关闭" style={{ width: 44, height: 44, border: 0, background: "none", color: "var(--color-neutral-700)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="x" size={22} /></button>
      </div>
      {ask && (
        <div style={{ flex: "none", margin: "0 16px 10px", display: "flex", alignItems: "center", gap: 8, padding: "8px 8px 8px 12px", borderRadius: 10, background: `color-mix(in srgb,${DANGER} 10%,transparent)`, color: DANGER, fontSize: 13, fontWeight: 700 }}>
          <span style={{ flex: 1 }}>这段录音还没保存，要放弃吗？</span>
          <button onClick={() => setAsk(false)} style={{ height: 36, padding: "0 10px", borderRadius: 8, border: 0, background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-text)", cursor: "pointer" }}>继续编辑</button>
          <button onClick={() => { setGuard(null); if (back) m.openSheet(back); else m.closeSheet(); }} style={{ height: 36, padding: "0 10px", borderRadius: 8, border: 0, background: DANGER, font: "inherit", fontSize: 13, fontWeight: 800, color: "#fff", cursor: "pointer" }}>放弃</button>
        </div>
      )}
      <div className="m-scroll" style={{ padding: "0 16px 8px", display: "flex", flexDirection: "column", gap: 14 }}>
        {live ? (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "12px 14px", borderRadius: 12, background: "var(--color-surface)" }}>
              <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>用自然的语气朗读这句话</span>
              <span style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.55 }}>{REC_TEXT}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "6px 0 2px" }}>
              <span style={{ fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 30, fontVariantNumeric: "tabular-nums", color: recording ? DANGER : "var(--color-text)" }}>{clock(shown / 1000)}</span>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 3, height: 40, width: "100%" }}>
                {bars.map((h, i) => <span key={i} style={{ width: 3, flex: "none", borderRadius: 2, height: `${Math.round(h * 100)}%`, background: recording ? DANGER : clip ? (playing ? "var(--color-accent)" : "var(--color-neutral-500)") : "var(--color-neutral-300)" }} />)}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
                {clip && <button onClick={play} aria-label="试听录音" style={round(48)}><MIcon name={playing ? "pause" : "play"} size={18} /></button>}
                <button onClick={() => (recording ? stop() : void start())} aria-label={recording ? "停止" : clip ? "重录" : "开始录制"}
                  style={{ width: 76, height: 76, borderRadius: "50%", border: "4px solid var(--color-accent-200)", background: recording ? DANGER : "var(--color-accent)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", boxShadow: "var(--shadow-md)" }}>
                  <MIcon name={recording ? "stop" : "mic"} size={recording ? 26 : 30} w={recording ? 2 : 1.8} />
                </button>
                {clip && <span style={{ width: 48 }} />}
              </div>
              <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{recording ? "录制中… 再点一次停止" : clip ? `已录 ${clock(shown / 1000)} · 点按钮重录` : "点击开始录制 · 建议 8–15 秒，环境尽量安静"}</span>
            </div>
          </>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px", borderRadius: 12, background: "var(--color-surface)" }}>
            <span style={{ display: "flex", gap: 6, fontSize: 13, lineHeight: 1.5, color: "var(--color-neutral-800)" }}>
              <span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="info" size={14} /></span>
              当前连接不是 HTTPS，浏览器不允许网页直接录音。可以用手机自带的录音机录一段 8–15 秒清晰的人声，再选择这个录音文件。
            </span>
            <button className="btn btn-secondary" onClick={() => file.current?.click()} style={{ minHeight: 46, justifyContent: "center", fontSize: 15, gap: 6 }}><MIcon name="mic" size={14} />{clip ? "换一个录音文件" : "用系统录音 / 选择录音文件"}</button>
            {clip && (
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <button onClick={play} aria-label="试听录音" style={round(40)}><MIcon name={playing ? "pause" : "play"} size={16} /></button>
                <span style={{ flex: 1, minWidth: 0, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{clip.filename}</span>
              </div>
            )}
          </div>
        )}
        {clip && (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={label}>名称</span>
              <input className="m-field" aria-label="音色名称" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：房东 · 慵懒中年女声" style={{ minHeight: 46, padding: "0 12px" }} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={label}>音色描述 · 必填 · 会写进 H3 提示词</span>
              <textarea className="m-field" aria-label="音色描述" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="写清性别、年龄、音高、质感和说话习惯"
                style={{ minHeight: 84, padding: "10px 12px", lineHeight: 1.5, resize: "none", ...(desc.trim() ? {} : { borderColor: DANGER }) }} />
              {TAGS.map(([g, tags]) => (
                <div key={g} className="m-hscroll" style={{ alignItems: "center" }}>
                  <span style={{ flex: "none", width: 30, fontSize: 11, color: "var(--color-neutral-600)" }}>{g}</span>
                  {tags.map((t) => <button key={t} className="m-chip" aria-pressed={desc.includes(t)} onClick={() => setDesc(toggleTag(desc, t))} style={{ height: 34, padding: "0 12px", fontWeight: 600 }}>{t}</button>)}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {clip && (
        <div style={{ flex: "none", padding: "10px 16px 6px", borderTop: "1px solid var(--color-divider)" }}>
          <button className="btn btn-primary" onClick={() => void save()} disabled={!cleanName || !desc.trim() || saving} style={{ width: "100%", minHeight: 50, justifyContent: "center", fontSize: 16 }}>{saving ? "保存中…" : bind ? "保存并使用" : "保存音色"}</button>
          {(!cleanName || !desc.trim()) && <div style={{ paddingTop: 6, textAlign: "center", fontSize: 12, color: "var(--color-neutral-600)" }}>{!desc.trim() ? "写上音色描述后才能保存" : "填写名称后才能保存"}</div>}
        </div>
      )}
      <input ref={file} type="file" accept="audio/*" capture hidden onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) setClip({ blob: f, filename: f.name, ms: null, url: URL.createObjectURL(f), recorded: false });
      }} />
    </>
  );
}
