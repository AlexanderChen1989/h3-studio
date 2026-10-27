"use client";
import { useEffect, useState } from "react";
import { featureOn, recipeFor } from "@/lib/recipes";
import type { Resource } from "@/lib/types";
import { api } from "../../api";
import { readPref, writePref } from "../../prefs";
import { MIcon } from "../MIcon";
import { AdvToggle, NumRow, Rows, Section, SelectRow, SheetFoot, SwitchRow, TextRow } from "../rows";
import { useM } from "../shell";
import { aiBody, aiIssue, aiModels, aiRatios, aiSizeError, aiSizeLabel, AI_DRAFT_KEY, AI_PX, imageLeft, parseAiDraft, type AiDraft, type AiPx } from "../tools-vm";
import { DANGER, MSeg, ResThumb, SheetHead, useOnce } from "../ui";

const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
const shortName = (n: string) => baseName(n).replace(/_.*$/, "");
const area: React.CSSProperties = { width: "100%", boxSizing: "border-box", minHeight: 84, padding: "10px 12px", font: "inherit", fontSize: 15, lineHeight: 1.5, resize: "vertical" };

/**
 * AI 生成图片 (design 20, ai): 文生图 or 引用编辑 (up to 3 references, picked pack by pack), the prompt, how many and
 * the ratio (every desktop preset); where it is saved sits in the main area (closure 06); 尺寸 (MP levels, 自定义像素数,
 * 自定义宽 × 高) and seed (hidden while random, closure 07) under 高级设置. The cost and what is left this month are
 * under the button. It reopens with the last input (kept in this browser, as the desktop dialog), so generating again
 * after 生成 needs no retyping; opened from a pack, it saves into that pack.
 */
export function AiImageSheet({ packId }: { packId?: string }) {
  const m = useM();
  const { state } = m;
  const packs = state.packs.filter((p) => !m.hidden.has(p.id));
  const models = aiModels(state.config);
  const [d, setD] = useState<AiDraft>(() => {
    const last = parseAiDraft(readPref(AI_DRAFT_KEY, null));
    return { ...last, packId: packId ?? (last.packId || packs[0]?.id) ?? "" };
  });
  useEffect(() => writePref(AI_DRAFT_KEY, d), [d]);
  const [picking, setPicking] = useState(false);
  const [poolPack, setPoolPack] = useState<string | null>(null);
  const [adv, setAdv] = useState(false);
  const submitting = useOnce();
  const set = (p: Partial<AiDraft>) => setD((x) => ({ ...x, ...p }));
  const res = (id: string) => state.resources.find((r) => r.id === id);
  const pack = packs.find((p) => p.id === d.packId) ?? packs[0];
  const draft: AiDraft = { ...d, packId: pack?.id ?? "", model: models.some((x) => x.v === d.model) ? d.model : "qwen", refs: d.refs.filter((id) => res(id)) };
  const left = state.me ? imageLeft(state.me, state.usage.images, state.jobs) : 0;
  const issue = !pack ? "先新建一个资源包" : aiIssue(draft, left);
  const isEdit = draft.wf === "edit";
  const wh = draft.px === "wh", follow = !wh && draft.ratio === "src";
  const sizeErr = aiSizeError(draft);
  /** Choosing a 尺寸 while following reference @1 switches to 16:9 (as the desktop does); 自定义宽 × 高 ignores 比例. */
  const pickPx = (px: AiPx | "src") => { if (px !== "src") set({ px, ratio: px !== "wh" && d.ratio === "src" ? "16:9" : d.ratio }); };
  const submit = async () => {
    const out = await m.run(api.post<{ resources: Resource[] }>("/api/generate/image", aiBody(draft)));
    if (!out) return;
    m.closeSheet();
    m.toast(`已提交至 ComfyUI · ${out.resources.length} 张图片`, { label: "查看", fn: () => m.go("/mobile/tasks") });
  };

  if (picking) {
    const cur = packs.find((p) => p.id === poolPack) ?? pack;
    const pool = state.resources.filter((r) => r.packId === cur?.id && r.type === "image" && r.status === "ready" && !m.hidden.has(r.id));
    const pick = (r: Resource) => {
      const i = draft.refs.indexOf(r.id);
      if (i >= 0) return set({ refs: draft.refs.filter((x) => x !== r.id) });
      if (draft.refs.length >= 3) return m.toast("最多选择 3 张参考图");
      set({ refs: [...draft.refs, r.id] });
    };
    return (
      <>
        <SheetHead title="选择参考图" sub="最多 3 张 · 再点一次可移除" onClose={() => setPicking(false)} done />
        <div className="m-hscroll" style={{ flex: "none", margin: 0, paddingBottom: 10 }}>
          {packs.map((p) => <button key={p.id} className="m-chip" aria-pressed={p.id === cur?.id} onClick={() => setPoolPack(p.id)}>{p.name}</button>)}
        </div>
        <div className="m-scroll" style={{ padding: "2px 16px 12px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
            {pool.map((r) => {
              const i = draft.refs.indexOf(r.id);
              return (
                <button key={r.id} onClick={() => pick(r)} style={{ display: "flex", flexDirection: "column", gap: 4, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", minWidth: 0, cursor: "pointer", opacity: i < 0 && draft.refs.length >= 3 ? 0.4 : 1 }}>
                  <ResThumb r={r} icon={22} style={{ width: "100%", aspectRatio: "1", borderRadius: 10, outline: i >= 0 ? "2.5px solid var(--color-accent)" : "none", outlineOffset: 2 }}>
                    {i >= 0 && <span style={{ position: "absolute", left: 5, top: 5, minWidth: 22, height: 22, padding: "0 6px", boxSizing: "border-box", borderRadius: 6, background: "var(--color-accent)", color: "var(--color-surface)", fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>@{i + 1}</span>}
                  </ResThumb>
                  <span style={{ fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{baseName(r.name)}</span>
                </button>
              );
            })}
          </div>
          {!pool.length && <div style={{ padding: "24px 0", textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>这个资源包没有图片</div>}
        </div>
      </>
    );
  }

  const model = models.find((x) => x.v === draft.model) ?? models[0];
  const cap = isEdit ? "img_edit" : (`img_t2i_${draft.model}` as const);
  return (
    <>
      <SheetHead title="AI 生成图片" sub={`存入「${pack?.name ?? "—"}」 · ComfyUI 生成`} onClose={m.closeSheet} />
      <div className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 16 }}>
        <Section title={isEdit ? "参考图 + 指令 → 编辑 / 融合，最多 3 张参考图" : "提示词 → 图片"}>
          <MSeg value={draft.wf} onChange={(wf) => set({ wf, ratio: wf === "edit" ? "src" : d.ratio === "src" ? "16:9" : d.ratio })} options={[{ value: "t2i", label: "文生图" }, { value: "edit", label: "引用编辑" }]} />
        </Section>
        {!isEdit && models.length > 1 && (
          <Section title="生图模型">
            <MSeg value={draft.model} onChange={(model) => set({ model })} options={models.map((x) => ({ value: x.v, label: x.label }))} />
            <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{model?.hint}</span>
          </Section>
        )}
        {isEdit && (
          <Section title={`参考图 · ${draft.refs.length}/3`}>
            <div className="m-hscroll" style={{ padding: "2px 16px" }}>
              {draft.refs.map((id, i) => {
                const r = res(id)!;
                return (
                  <div key={id} style={{ position: "relative", flex: "none", width: 80, display: "flex", flexDirection: "column", gap: 3 }}>
                    <ResThumb r={r} icon={20} style={{ width: 80, height: 80, borderRadius: 10 }} />
                    <span style={{ position: "absolute", left: 5, top: 5, fontSize: 11, fontWeight: 800, padding: "0 5px", borderRadius: 4, background: "var(--color-accent)", color: "var(--color-surface)" }}>@{i + 1}</span>
                    <button onClick={() => set({ refs: draft.refs.filter((x) => x !== id) })} aria-label="移除" style={{ position: "absolute", right: -6, top: -6, width: 36, height: 36, padding: 0, border: 0, background: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                      <span style={{ width: 22, height: 22, borderRadius: "50%", background: "color-mix(in srgb,var(--color-neutral-900) 60%,transparent)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}><MIcon name="x" size={13} w={2} /></span>
                    </button>
                    <span style={{ fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{shortName(r.name)}</span>
                  </div>
                );
              })}
              {draft.refs.length < 3 && (
                <button onClick={() => setPicking(true)} style={{ flex: "none", width: 80, height: 80, borderRadius: 10, border: "1.5px dashed var(--color-neutral-400)", background: "none", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, font: "inherit", fontSize: 12, fontWeight: 700, color: "var(--color-accent-700)", cursor: "pointer" }}><MIcon name="plus" size={16} />添加</button>
              )}
            </div>
          </Section>
        )}
        <Section title={isEdit ? "编辑指令" : "提示词"}>
          <textarea className="m-field" aria-label={isEdit ? "编辑指令" : "提示词"} value={d.prompt} onChange={(e) => set({ prompt: e.target.value })}
            placeholder={isEdit ? "例如：让 @1 撑着 @2 站在雨夜霓虹街口" : "例如：雨夜霓虹街口，湿润路面反光，35mm 电影感"} style={area} />
        </Section>
        <Section title="数量">
          <MSeg value={draft.count} onChange={(count) => set({ count })} options={([1, 2, 4] as const).map((n) => ({ value: n, label: `${n} 张` }))} />
        </Section>
        <Section title="比例">
          <RatioGrid ratios={aiRatios(draft.wf)} value={wh ? null : draft.ratio} dim={wh} onPick={(ratio) => set({ ratio, px: wh ? "1" : d.px })} />
          {sizeErr
            ? <span style={{ fontSize: 12, fontWeight: 700, color: DANGER }}>{sizeErr}</span>
            : <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>输出尺寸 {aiSizeLabel(draft)}{wh ? " · 自定义宽高，不按比例" : ""}</span>}
        </Section>
        <Rows>
          <SelectRow label="存入资源包" value={pack?.id ?? ""} options={packs.map((p) => ({ v: p.id, l: p.name }))} onChange={(packId) => set({ packId })} />
        </Rows>
        <AdvToggle open={adv} onToggle={() => setAdv(!adv)} label="高级设置 · 尺寸 / 种子" />
        {adv && (
          <Rows>
            <SelectRow<AiPx | "src"> label="尺寸" sub={follow ? "跟随原图时与参考图 @1 一致；选择尺寸会切换到 16:9" : undefined} value={follow ? "src" : draft.px}
              options={[...(follow ? [{ v: "src" as const, l: "跟随参考图 @1" }] : []), ...AI_PX]} onChange={pickPx} />
            {draft.px === "cmp" && !follow && <NumRow label="像素数" sub="0.5–2.4 MP，按所选比例" value={draft.cmp} min={0.5} max={2.4} step={0.1} unit=" MP" onChange={(cmp) => set({ cmp })} />}
            {wh && (
              <>
                <TextRow label="宽" sub="按 32 像素对齐 · 256–4096" value={d.cw} placeholder="1280" inputMode="numeric" live onSave={(x) => set({ cw: x.replace(/\D/g, "") })} />
                <TextRow label="高" sub="宽 × 高最多 2.4 MP" value={d.ch} placeholder="720" inputMode="numeric" live onSave={(x) => set({ ch: x.replace(/\D/g, "") })} />
              </>
            )}
            <SwitchRow label="随机种子" on={draft.rand} onChange={(rand) => set({ rand })} />
            {!draft.rand && <TextRow label="种子" value={d.seed} placeholder="例如 42" inputMode="numeric" live onSave={(x) => set({ seed: x.replace(/\D/g, "") })} />}
          </Rows>
        )}
        {featureOn(state.config, "wfHint") && <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>工作流 · {recipeFor(state.config, cap).label}</span>}
      </div>
      <SheetFoot line={issue ?? `消耗 ${draft.count} 张 · 本月剩余 ${left} 张`} lineTone={issue ? "strong" : "muted"}>
        <button className="btn btn-primary" onClick={() => void submitting.once(submit)} disabled={!!issue || submitting.busy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}><MIcon name="sparkle" size={17} />生成</button>
      </SheetFoot>
    </>
  );
}

const shape = (a: number, b: number, m: number) => ({ w: Math.round(a >= b ? m : (m * a) / b), h: Math.round(a >= b ? (m * b) / a : m) });

/**
 * 比例 as the desktop draws them (a shape over each ratio), four to a row; 跟随原图 takes a row of its own. Dimmed and
 * unselected while 自定义宽 × 高 is on (tapping one goes back to an MP level).
 */
function RatioGrid({ ratios, value, dim, onPick }: { ratios: readonly string[]; value: string | null; dim: boolean; onPick: (r: string) => void }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: 8, opacity: dim ? 0.5 : 1 }}>
      {ratios.map((r) => {
        const on = r === value, src = r === "src";
        const sh = src ? { w: 16, h: 16 } : shape(...(r.split(":").map(Number) as [number, number]), 22);
        return (
          <button key={r} aria-pressed={on} aria-label={src ? "跟随原图" : r} onClick={() => onPick(r)}
            style={{ gridColumn: src ? "1 / -1" : undefined, display: "flex", flexDirection: src ? "row" : "column", alignItems: "center", justifyContent: "center", gap: src ? 8 : 4, minHeight: src ? 44 : 60, padding: "6px 4px", borderRadius: 10, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)", color: on ? "var(--color-accent-800)" : "var(--color-neutral-800)", font: "inherit", cursor: "pointer" }}>
            <span style={{ height: src ? 16 : 24, display: "flex", alignItems: "center" }}>
              <span style={{ width: sh.w, height: sh.h, borderRadius: 3, border: `1.5px ${src ? "dashed" : "solid"} ${on ? "var(--color-accent)" : "var(--color-neutral-500)"}`, background: on ? "var(--color-accent-200)" : "transparent" }} />
            </span>
            <span style={{ fontSize: 13, fontWeight: 700 }}>{src ? "跟随原图 · 按参考图 @1 比例" : r}</span>
          </button>
        );
      })}
    </div>
  );
}
