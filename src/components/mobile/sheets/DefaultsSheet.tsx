"use client";
import { RATIOS, RES_PRESETS, type Ratio, type Res } from "@/lib/dims";
import { MODE_LABEL, MODEL_LABEL, VIDEO_MODELS, type SegmentMode, type VideoModel } from "@/lib/labels";
import type { UserConfig } from "@/lib/types";
import { api } from "../../api";
import { Note, Rows, Section, SelectRow, SwitchRow } from "../rows";
import { useM } from "../shell";
import { MSeg, SheetHead, useQueue } from "../ui";

const DURS = [5, 8, 10, 15];

/**
 * 默认设置 (design 27, df): what new videos and segments start with, the 改写模型 and whether a rewrite is used at once.
 * They live in each person's config, which only an admin changes (spec round 3): an admin edits their own here,
 * everyone else sees them.
 */
export function DefaultsSheet() {
  const m = useM();
  const { state } = m;
  const c = state.config;
  const admin = state.me?.role === "admin";
  const queue = useQueue();
  // Each change builds on the newest config (m.latest), in order, so a quick second change keeps the first.
  const set = (p: Partial<UserConfig>) => {
    const me = state.me;
    if (!admin || !me) return;
    queue(() => m.run(api.put(`/api/admin/configs/${me.id}`, { ...m.latest().config, ...p })));
  };
  const keyed = c.models.filter((x) => x.key);
  const durs = DURS.includes(c.defDur) ? DURS : [...DURS, c.defDur].sort((a, b) => a - b);
  const lock: React.CSSProperties = admin ? {} : { pointerEvents: "none", opacity: 0.6 };
  return (
    <>
      <SheetHead title="默认设置" sub="新建视频和片段时使用；改动不影响已有内容" onClose={m.closeSheet} done />
      <div className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 16 }}>
        {!admin && <Note>默认设置由管理员配置，如需调整请联系管理员。</Note>}
        <div aria-disabled={!admin} style={{ display: "flex", flexDirection: "column", gap: 16, ...lock }}>
          <Section title="默认画幅">
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8 }}>
              {RATIOS.map(({ r, hint }) => {
                const on = c.defRatio === r;
                return (
                  <button key={r} aria-pressed={on} onClick={() => set({ defRatio: r as Ratio })} style={{ minHeight: 52, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, borderRadius: 10, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)", color: on ? "var(--color-accent-800)" : "var(--color-neutral-800)", font: "inherit", cursor: "pointer" }}>
                    <span style={{ fontSize: 14, fontWeight: 800 }}>{r}</span><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{hint}</span>
                  </button>
                );
              })}
            </div>
          </Section>
          <Section title="默认分辨率"><MSeg value={c.defRes} onChange={(defRes) => set({ defRes: defRes as Res })} options={RES_PRESETS.map((o) => ({ value: o.v as string, label: o.v }))} /></Section>
          <Section title="默认生成模式"><MSeg value={c.defMode} onChange={(defMode) => set({ defMode })} options={(["text", "frames", "ref"] as SegmentMode[]).map((k) => ({ value: k, label: MODE_LABEL[k] }))} /></Section>
          <Section title="默认片段时长"><MSeg value={c.defDur} onChange={(defDur) => set({ defDur })} options={durs.map((d) => ({ value: d, label: `${d}s` }))} /></Section>
          <Rows>
            <SelectRow label="默认视频模型" value={c.defVideoModel} options={VIDEO_MODELS.map((v) => ({ v, l: MODEL_LABEL[v] }))} onChange={(v) => set({ defVideoModel: v as VideoModel })} />
            <SelectRow label="默认改写模型" sub={keyed.length ? undefined : "没有已配置 Key 的模型"} disabled={!keyed.length} value={keyed.some((x) => x.name === c.rwModel) ? c.rwModel : keyed[0]?.name ?? ""} options={keyed.map((x) => ({ v: x.name, l: x.name }))} onChange={(rwModel) => { set({ rwModel }); m.setRwModel(null); }} />
            <SwitchRow label="改写后自动使用改写稿" sub="关闭后需在片段里手动切到「改写稿」" on={c.autoUseRw} onChange={(autoUseRw) => set({ autoUseRw })} />
          </Rows>
        </div>
      </div>
    </>
  );
}
