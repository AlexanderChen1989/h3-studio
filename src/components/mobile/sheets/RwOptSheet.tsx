"use client";
import { useEffect, useState } from "react";
import { api } from "../../api";
import { copyText } from "../../ui/clipboard";
import { useGenerate } from "../generate";
import { rwModelName } from "../mvm";
import { MIcon } from "../MIcon";
import { useM } from "../shell";
import { SheetFoot } from "../rows";
import { SheetHead } from "../ui";

/**
 * AI 改写 (design 26, ro): pick the 改写模型 (only those with an API key), copy the 改写指令 to use any LLM, or rewrite
 * now. The instruction is fetched when the sheet opens, so the copy happens within the tap (iOS needs that).
 */
export function RwOptSheet({ segId }: { segId: string }) {
  const m = useM();
  const gen = useGenerate();
  const { state } = m;
  const c = state.config;
  const seg = state.segments.find((s) => s.id === segId);
  const [instruction, setInstruction] = useState<string | null>(null);
  const hasPrompt = !!seg?.prompt.trim();
  useEffect(() => {
    if (!hasPrompt) return;
    let live = true;
    api.get<{ instruction: string }>(`/api/segments/${segId}/rewrite`).then((r) => { if (live) setInstruction(r.instruction); }, () => undefined);
    return () => { live = false; };
  }, [segId, hasPrompt]);
  if (!seg) return null;
  const cur = rwModelName(m.rwModel, c);
  const admin = state.me?.role === "admin";
  const copy = () => {
    if (!instruction) return;
    void copyText(instruction).then((ok) => m.toast(ok ? "改写指令已复制，可粘贴到任意大模型" : "复制失败"));
  };
  const run = async () => {
    m.closeSheet();
    const out = await gen.rewrite(segId);
    if (out) m.toast(out.rewrite?.use === "rw" ? "改写完成 · 生成将使用改写稿" : "改写完成 · 可在「生成使用」里选改写稿");
  };
  return (
    <>
      <SheetHead title="AI 改写" sub="把素材与音色描述写进结构化提示词" onClose={m.closeSheet} done />
      <div className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" }}>改写模型</span>
          {c.models.map((x) => {
            const on = x.name === cur;
            return (
              <button key={x.id} aria-pressed={on} onClick={() => (x.key ? m.setRwModel(x.name) : m.toast(`「${x.name}」未配置 API Key，请联系管理员`))}
                style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 58, padding: "8px 14px", borderRadius: 12, border: `1.5px solid ${on ? "var(--color-accent)" : "transparent"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)", opacity: x.key ? 1 : 0.5, font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                  <span style={{ fontSize: 15, fontWeight: 800 }}>{x.name}</span>
                  <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{x.provider} · {x.key ? `Key ${x.key}` : "未配置 API Key"}</span>
                </span>
                {on && <span style={{ color: "var(--color-accent)" }}><MIcon name="check" size={22} w={2} /></span>}
              </button>
            );
          })}
          {!c.models.length && <span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>还没有改写模型，请联系管理员</span>}
          <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>
            {c.autoUseRw ? "改写完成后自动用于生成" : "改写完成后需要手动切换到「改写稿」"}{admin ? "（可在「我的 › 默认设置」修改）" : "（由管理员在默认设置中配置）"}
          </span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" }}>用其他大模型改写</span>
          <button className="btn btn-secondary" onClick={() => (hasPrompt ? copy() : m.toast("先写提示词"))} disabled={hasPrompt && !instruction} style={{ minHeight: 46, justifyContent: "center", fontSize: 15, gap: 6 }}>
            <MIcon name="copy" size={18} />{hasPrompt && !instruction ? "准备指令…" : "复制改写指令"}
          </button>
          <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>指令包含素材编号与音色描述。粘贴到任意大模型，把结果贴回「改写稿」。</span>
        </div>
      </div>
      <SheetFoot>
        <button className="btn btn-primary" onClick={() => void run()} disabled={!cur || !hasPrompt || !!m.rwBusy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}>
          <MIcon name="sparkle" size={17} />{cur ? `用 ${cur} 改写` : "没有可用的改写模型"}
        </button>
      </SheetFoot>
    </>
  );
}
