"use client";
import type { Resource, Segment } from "@/lib/types";
import { useState } from "react";
import { api } from "../api";
import { useWb } from "../ctx";
import { copyText } from "../ui/clipboard";
import { Corners, Dialog } from "../ui/Dialog";
import { EditableText } from "../ui/EditableText";
import { Icon, Spinner } from "../ui/Icon";
import { voiceRefSummary } from "../vm";

export type RewriteEdit = { rewriteText?: string; rewriteUse?: "orig" | "rw"; rewriteCurrent?: true };

type Props = {
  seg: Segment;
  promptLabel: string;
  promptPh: string;
  /** 改写稿已过期: the materials changed since the rewrite (rewriteChanges). */
  stale: string[];
  models: string[];
  model: string;
  setModel: (m: string) => void;
  busy: boolean;
  onRun: () => Promise<boolean>;
  commitPrompt: (prompt: string) => Promise<unknown>;
  /** Resolves once a save of the prompt box (blurred by the click) has landed. */
  promptSaved: () => Promise<unknown>;
  patch: (p: RewriteEdit) => Promise<unknown>;
  onAdopted: () => void;
  onClose: () => void;
};

/** AI 改写 (design v21): original and rewrite side by side; rewrite with a model, or copy the instruction to any LLM and paste back. */
export function RewriteDialog({ seg, promptLabel, promptPh, stale, models, model, setModel, busy, onRun, commitPrompt, promptSaved, patch, onAdopted, onClose }: Props) {
  const { state, run, toast } = useWb();
  const rw = seg.rewrite;
  // What is typed in the result box; 采用 sends it with use:"rw", so it does not matter which of the two saves lands first.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? rw?.text ?? "";
  const rewrite = async () => { if (await onRun()) setTyped(null); };
  const copy = async () => {
    await promptSaved();
    const out = await run(api.get<{ instruction: string }>(`/api/segments/${seg.id}/rewrite`));
    if (!out) return;
    toast((await copyText(out.instruction)) ? "改写指令已复制，可粘贴到任意大模型" : "复制失败");
  };
  const adopt = async () => {
    // 采用 takes the text as written for the materials the segment has now.
    const body: RewriteEdit = { rewriteText: text, rewriteUse: "rw", rewriteCurrent: true };
    if (await run(api.patch(`/api/segments/${seg.id}`, body), "生成将使用改写提示词")) onAdopted();
  };
  const field = { minHeight: 340, width: "100%", fontSize: 13, lineHeight: 1.55 } as const;
  return (
    <Dialog width={1080} onClose={onClose} style={{ maxHeight: "92vh", overflow: "auto", gap: "var(--space-4)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span className="dialog-title" style={{ flex: 1, minWidth: 200 }}>AI 改写提示词 · {seg.name}</span>
        <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="关闭"><Icon name="x" size={18} /></button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: "var(--space-4)" }}>
        <div className="field" style={{ margin: 0 }}>
          <label>原始{promptLabel}</label>
          <EditableText multiline value={seg.prompt} onCommit={commitPrompt} delayMs={700} placeholder={promptPh} className="input" style={field} />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 5 }}>
            <label style={{ margin: 0, flex: 1 }}>改写结果 {rw && <span style={{ fontWeight: 400, fontSize: 11, color: "var(--color-neutral-600)" }}>· {rw.meta}</span>}</label>
            {!busy && !!rw?.warnings.length && <RewriteNotes notes={rw.warnings} />}
          </div>
          {!busy && stale.length > 0 && <StaleNote changed={stale} style={{ marginBottom: 6 }} />}
          <div style={{ position: "relative" }}>
            <EditableText multiline value={rw?.text ?? ""} onCommit={(t) => patch({ rewriteText: t })} onDraft={setTyped} className="input"
              placeholder="点击下方「改写」用所选模型生成；或「复制改写指令」到任意大模型，把结果粘贴到这里" style={{ ...field, background: "var(--color-accent-100)" }} />
            {busy && <RewriteBusy model={model} fontSize={13} />}
          </div>
        </div>
      </div>
      {seg.mode === "ref" && <VoiceRefRow seg={seg} staleVoice={!busy && !!rw && stale.includes("音色")} busy={busy} onRewrite={() => void rewrite()} onManage={onClose} resources={state.resources} />}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <select className="input" value={model} onChange={(e) => setModel(e.target.value)} title="改写模型" disabled={!models.length} style={{ width: "auto", minHeight: 34, padding: "4px 10px", fontSize: 13 }}>
          {models.length ? models.map((m) => <option key={m} value={m}>{m}</option>) : <option value="">未配置模型</option>}
        </select>
        <button className="btn btn-secondary" onClick={() => void rewrite()} disabled={busy || !models.length} title={models.length ? "" : "还没有可用的改写模型，请管理员在后台「配置管理 → 模型管理」中添加"}>
          <Icon name="sparkle" size={13} />{busy ? "改写中…" : rw ? "重新改写" : "改写"}
        </button>
        <button className="btn btn-ghost" onClick={() => void copy()} title="复制完整改写指令（规则 + 素材与音色说明 + 原始提示词），可粘贴到任意大模型使用"><Icon name="copy" size={14} />复制改写指令</button>
        <span style={{ flex: 1 }} />
        <button className="btn btn-ghost" onClick={onClose}>取消</button>
        <button className="btn btn-primary blueprint" onClick={() => void adopt()} disabled={busy || !text.trim()}>采用改写结果<Corners /></button>
      </div>
    </Dialog>
  );
}

/**
 * 音色引用 (design 2026-10-25): which 音色 the rewrite writes in as <Audio N>, and which are left out; 管理绑定 goes back
 * to the segment's pictures. A 音色 changed since the rewrite makes it stale.
 */
function VoiceRefRow({ seg, staleVoice, busy, onRewrite, onManage, resources }: { seg: Segment; staleVoice: boolean; busy: boolean; onRewrite: () => void; onManage: () => void; resources: Resource[] }) {
  const v = voiceRefSummary(seg, resources);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px 14px", borderRadius: 8, background: "var(--color-neutral-100)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, flex: "none" }}><Icon name="mic" size={15} />音色引用</span>
        <span style={{ flex: "1 1 300px", minWidth: 0, lineHeight: 1.55, color: v.has ? undefined : "var(--color-neutral-700)" }}>{v.line}</span>
        <button className="btn btn-ghost" onClick={onManage} style={{ fontSize: 12, padding: "2px 8px", minHeight: 26 }}>管理绑定</button>
      </div>
      {v.has && <span style={{ fontSize: 11, color: "var(--color-neutral-600)", lineHeight: 1.5 }}>改写会把每个音色的描述写进提示词并注明「只参考音色」；音色和人物外貌反差大时，会写明「不要按外貌调整声音」。</span>}
      {staleVoice && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "6px 10px", borderRadius: 6, background: "var(--color-surface)", border: "1px solid var(--color-danger,#b4443c)", color: "var(--color-danger,#b4443c)", fontSize: 12 }}>
          <Icon name="warn" size={14} /><span style={{ flex: "1 1 200px" }}>音色已变化，当前改写稿已过期。重新改写后才会写入新的音色描述。</span>
          <button className="btn btn-secondary" onClick={onRewrite} disabled={busy} style={{ fontSize: 12, padding: "2px 8px", minHeight: 26 }}>重新改写</button>
        </div>
      )}
    </div>
  );
}

export function RewriteBusy({ model, fontSize = 12 }: { model: string; fontSize?: number }) {
  return (
    <div style={{ position: "absolute", inset: 0, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 80%,transparent)", fontSize, color: "var(--color-accent-700)" }}>
      <Spinner size={14} />{model} 改写中…
    </div>
  );
}

/** 改写提示 (design v17, fixed in v21): a ⚠ n badge whose popover lists the rewrite's warnings; fixed so no panel or dialog clips it. */
export function RewriteNotes({ notes }: { notes: string[] }) {
  const [at, setAt] = useState<{ top: number; left: number; w: number } | null>(null);
  const show = (el: HTMLElement) => {
    const b = el.getBoundingClientRect();
    const w = Math.min(360, window.innerWidth * 0.8);
    setAt({ top: b.bottom, left: Math.max(8, Math.min(b.right - w, window.innerWidth - w - 8)), w });
  };
  return (
    <div onMouseEnter={(e) => show(e.currentTarget)} onMouseLeave={() => setAt(null)} style={{ position: "relative", display: "flex" }}>
      <span tabIndex={0} onFocus={(e) => show(e.currentTarget)} onBlur={() => setAt(null)} aria-label={`改写提示 ${notes.length} 条`}
        style={{ display: "flex", alignItems: "center", gap: 4, padding: "2px 7px", borderRadius: 5, fontSize: 12, fontWeight: 600, cursor: "default", color: "var(--color-accent-700)", background: "var(--color-accent-100)" }}>
        <Icon name="warn" size={14} />{notes.length}
      </span>
      {at && (
        <div style={{ position: "fixed", left: at.left, top: at.top, paddingTop: 6, zIndex: 200, width: at.w }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "12px 14px", borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-bg)", boxShadow: "var(--shadow-lg)", maxHeight: 280, overflowY: "auto" }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>改写提示 · {notes.length} 条</span>
            {notes.map((n, i) => (
              <div key={i} style={{ display: "flex", gap: 6, fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-700)" }}>
                <span style={{ flex: "none", marginTop: 2, color: "var(--color-accent-700)" }}><Icon name="warn" size={14} /></span><span style={{ textWrap: "pretty" }}>{n}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** 改写稿已过期: the rewrite spells out pictures the segment no longer has. */
export function StaleNote({ changed, style }: { changed: string[]; style?: React.CSSProperties }) {
  const what = changed.every((c) => c === "衔接") ? "衔接方式" : changed.every((c) => c === "原文") ? "原文" : "素材";
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--color-accent-800)", ...style }}>
      <Icon name="warn" size={13} />{changed.join("、")}已变更，改写稿是按之前的{what}写的
    </span>
  );
}

type StaleProps = { changed: string[]; onRewrite: () => void; onOrig: () => void; onKeep: () => void; onClose: () => void };

/** Generating with a rewrite written for other materials: rewrite first, use the original prompt, or keep the rewrite. */
export function StaleRewriteDialog({ changed, onRewrite, onOrig, onKeep, onClose }: StaleProps) {
  return (
    <Dialog width={520} onClose={onClose}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className="dialog-title" style={{ flex: 1 }}>改写稿已过期</span>
        <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="关闭"><Icon name="x" size={18} /></button>
      </div>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--color-neutral-800)" }}>
        改写后{changed.join("、")}已变更。
        {changed.some((c) => c !== "衔接") && "改写稿里逐一描述了当时的素材，继续使用的话，生成结果可能仍然像旧素材。"}
        {changed.includes("衔接") && "改写稿开头没有按「是否衔接前一片段」来写：衔接时开头应先延续上一段结尾约 2 秒，否则容易一开始就硬切。"}
      </p>
      <div className="dialog-actions" style={{ flexWrap: "wrap" }}>
        <button className="btn btn-ghost" onClick={onKeep} title="之后不再提醒，直到素材再次变更">仍用当前改写稿</button>
        <button className="btn btn-secondary" onClick={onOrig} title="只这一次，不改「生成使用」的选择">用原始提示词生成</button>
        <button className="btn btn-primary blueprint" onClick={onRewrite}><Icon name="sparkle" size={13} />重新改写并生成<Corners /></button>
      </div>
    </Dialog>
  );
}
