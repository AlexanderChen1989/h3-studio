"use client";
import { useState } from "react";
import { clock } from "@/lib/dims";
import { parseScript, voiceAlias } from "@/lib/tts-script";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Seg } from "../ui/Seg";
import { ttsSummary } from "../vm";

export function TtsDialog({ packId, voiceIds }: { packId: string; voiceIds?: string[] }) {
  const { state, close, run, go, open } = useWb();
  const pack = state.packs.find((p) => p.id === packId);
  // 音色 are resources since the 2026-10-24 design: every ready one in the packs in view, this pack's first.
  const voices = state.resources.filter((r) => r.type === "voice" && r.status === "ready").sort((a, b) => Number(b.packId === packId) - Number(a.packId === packId));
  const packName = (id: string) => state.packs.find((p) => p.id === id)?.name ?? "";
  const [sel, setSel] = useState<string[]>(voiceIds ?? []);
  const [text, setText] = useState("");
  const [speed, setSpeed] = useState<number>(state.config.ttsSpeed);
  const [busy, setBusy] = useState(false);
  const selected = sel.map((id) => voices.find((v) => v.id === id)).filter((v) => !!v);
  const { lines, unmatched } = parseScript(text, selected);
  const preview = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((raw) => {
    const m = /^\[([^\]]{1,40})\]\s*(.*)$/.exec(raw);
    const bad = unmatched.includes(raw);
    const ok = lines.find((l) => (m ? l.text === m[2].trim() : l.text === raw));
    return { raw, bad, who: bad ? (m?.[1] ?? "?") : ok?.who ?? "", text: m ? m[2] : raw, dur: ok ? clock(ok.estSec) : "" };
  }).filter((l) => l.text.trim());
  const invalid = !selected.length || !lines.length || unmatched.length > 0 || busy;
  const insert = (alias: string) => setText((t) => `${t}${t && !t.endsWith("\n") ? "\n" : ""}[${alias}] `);
  const submit = async () => {
    setBusy(true);
    const out = await run(api.post("/api/generate/tts", { packId, voiceIds: sel, script: text, speed }), "已加入队列 · TTS 合成");
    setBusy(false);
    if (out) close();
  };
  return (
    <Dialog width={680} onClose={close}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>TTS 合成语音</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ fontSize: 13, color: "var(--color-neutral-700)", marginTop: -6 }}>使用资源包里的音色，结果存入「{pack?.name}」</div>
      {!voices.length ? (
        <div style={{ padding: "24px 12px", textAlign: "center", fontSize: 13, color: "var(--color-neutral-600)", border: "1.5px dashed var(--color-neutral-400)", borderRadius: 8 }}>
          还没有音色，先<a href="#" onClick={(e) => { e.preventDefault(); open({ kind: "voiceUpload", packId }); }}>上传音色</a>（参考语音 + 逐字文本）
        </div>
      ) : (
        <div className="field"><label>音色 · 可多选（已选 {sel.length}）</label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 6 }}>
            {voices.map((v) => {
              const on = sel.includes(v.id);
              return (
                <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 7, border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
                  <button onClick={() => setSel(on ? sel.filter((x) => x !== v.id) : [...sel, v.id])} style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                    <span style={{ width: 18, height: 18, flex: "none", borderRadius: 6, border: "1.5px solid var(--color-accent)", background: on ? "var(--color-accent)" : "transparent", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>{on && <Icon name="check" size={12} />}</span>
                    <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                      <span style={{ fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.name}</span>
                      <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{[v.meta.lang, packName(v.packId)].filter(Boolean).join(" · ")}</span>
                    </span>
                  </button>
                  {on && <button onClick={() => insert(voiceAlias(v.name))} title="插入一行该角色台词" style={{ flex: "none", padding: "3px 8px", borderRadius: 5, border: 0, background: "var(--color-accent)", color: "#fff", font: "inherit", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>[{voiceAlias(v.name)}]</button>}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="field"><label>台词脚本 · 每行一句，格式 [角色] 台词；不写角色则使用第一个音色（独白）</label>
        <textarea className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={"[旁白] 夜色压低了整座城市。\n[阿离] 别回头，他们已经跟上来了。"} style={{ minHeight: 120, fontFamily: "ui-monospace,SFMono-Regular,Menlo,monospace", fontSize: 13, lineHeight: 1.7 }} />
      </div>
      {preview.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "10px 12px", borderRadius: 8, background: "var(--color-neutral-100)", maxHeight: 160, overflow: "auto" }}>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)", marginBottom: 2 }}>{ttsSummary(lines, unmatched)}</span>
          {preview.map((l, i) => (
            <div key={i} style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 13 }}>
              <span style={{ flex: "none", minWidth: 64, padding: "1px 8px", borderRadius: 5, fontSize: 11, fontWeight: 600, textAlign: "center", background: l.bad ? "var(--color-neutral-300)" : "var(--color-accent-100)", color: l.bad ? "var(--color-neutral-800)" : "var(--color-accent-800)" }}>{l.who}</span>
              <span style={{ flex: 1, minWidth: 0, color: "var(--color-neutral-800)" }}>{l.text}</span>
              <span style={{ flex: "none", fontSize: 11, color: "var(--color-neutral-600)" }}>{l.dur}</span>
            </div>
          ))}
        </div>
      )}
      <div className="field"><label>语速</label>
        <Seg value={speed} onChange={setSpeed} options={[0.8, 1, 1.2].map((v) => ({ value: v, label: `${v.toFixed(1)}x` }))} />
      </div>
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={() => { close(); go({ v: "pack", id: packId, type: "voice" }); }} style={{ marginRight: "auto" }}>管理音色</button>
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={submit} disabled={invalid}><Icon name="mic" />合成</button>
      </div>
    </Dialog>
  );
}
