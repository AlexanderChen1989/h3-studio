"use client";
import { useState } from "react";
import type { Job } from "@/lib/types";
import { DEF_SV, SeedVR2Schema, SV_OPTS, svModelLabel, type SeedVR2Cfg } from "@/lib/video-settings";
import { api } from "../../api";
import { MIcon } from "../MIcon";
import { videoSegs } from "../mvm";
import { AdvToggle, CheckBox, NumRow, Rows, Section, SelectRow, SheetFoot, SwitchRow, TextRow } from "../rows";
import { useM } from "../shell";
import { toggleAll } from "../tools-vm";
import { MSeg, SheetHead, useOnce } from "../ui";
import { postDefaultScale, postView } from "../video-vm";

/** The SeedVR2 parameters stay in this browser under the desktop's key, so both share them. */
const KEY = "h3studio-post-sv";
function loadSv(): SeedVR2Cfg {
  try {
    const p = SeedVR2Schema.safeParse({ ...DEF_SV, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") });
    return p.success ? p.data : DEF_SV;
  } catch {
    return DEF_SV;
  }
}
const saveSv = (v: SeedVR2Cfg) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage unavailable */ } };
const opts = (xs: readonly string[], label = (x: string) => x) => xs.map((v) => ({ v, l: label(v) }));

/**
 * 后处理 · SeedVR2 (design 19, po): upscale the take each picked segment uses; the result becomes a new version used
 * for export, the source stays (closure 05: the source is fixed when queued). Sampling, seed (hidden while random,
 * closure 07), colour, chunks and models under 高级设置.
 */
export function PostSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const { state } = m;
  const video = state.videos.find((v) => v.id === videoId);
  const segs = video ? videoSegs(state.segments, videoId) : [];
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [sv, setSvState] = useState<SeedVR2Cfg>(loadSv);
  const [scale, setScale] = useState<number | null>(null);
  const [adv, setAdv] = useState(false);
  const submitting = useOnce();
  if (!video) return null;
  const base = postView({ video, segs, takes: state.takes, jobs: state.jobs, sel, scale: 2 });
  // As the desktop: the scale starts from the takes (≤ ×2 and 1080p), not from the stored parameters.
  const want = scale ?? postDefaultScale(base.rows);
  const v = postView({ video, segs, takes: state.takes, jobs: state.jobs, sel, scale: want });
  const ok = v.scales.find((x) => x.k === want)?.ok !== false;
  const setSv = (p: Partial<SeedVR2Cfg>) => setSvState((cur) => { const next = { ...cur, ...p }; saveSv(next); return next; });
  const pickScale = (k: number) => { setScale(k); setSv({ scale: k }); };
  const toggle = (r: (typeof v.rows)[number]) => (r.queued ? m.toast("该片段已在超分队列中") : setSel({ ...sel, [r.id]: !r.on }));
  const submit = async () => {
    const out = await m.run(api.post<{ jobs: Job[] }>(`/api/videos/${videoId}/post`, { segmentIds: v.chosen, sv: { ...sv, scale: want }, interp: false }));
    if (!out) return;
    m.closeSheet();
    m.toast(`SeedVR2 ×${want} 已加入队列 · ${v.chosen.length} 个片段`, { label: "查看", fn: () => m.go("/mobile/tasks") });
  };
  const free = v.rows.filter((r) => !r.queued).map((r) => r.id);
  return (
    <>
      <SheetHead title="后处理 · SeedVR2 超分" sub="对片段的拼接版本精修放大，结果作为新版本并自动用于拼接；原版本保留" onClose={m.closeSheet} />
      <div className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 16 }}>
        {!v.rows.length ? (
          <div style={{ padding: "22px 16px", borderRadius: 12, border: "1.5px dashed var(--color-neutral-300)", fontSize: 14, textAlign: "center", color: "var(--color-neutral-600)" }}>还没有已完成的片段，生成后再来放大。</div>
        ) : (
          <>
            <Section title="片段" right={<button className="m-link" onClick={() => setSel(toggleAll(free, sel))} style={{ flex: "none", height: 36, padding: "0 6px", fontSize: 13, fontWeight: 800 }}>{v.allOn ? "全不选" : "全选"}</button>}>
              <Rows>
                {v.rows.map((r, i) => (
                  <button key={r.id} role="checkbox" aria-checked={r.on} onClick={() => toggle(r)} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 58, padding: "8px 14px", border: 0, borderTop: i ? "1px solid var(--color-divider)" : 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", opacity: r.queued ? 0.55 : 1 }}>
                    <CheckBox on={r.on} />
                    <span style={{ flex: "none", fontWeight: 800, fontSize: 13, color: "var(--color-accent-700)" }}>{r.idx}</span>
                    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                      <span style={{ fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
                      <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{r.sub}</span>
                    </span>
                  </button>
                ))}
              </Rows>
            </Section>
            <Section title="放大倍数">
              <MSeg value={want} onChange={pickScale} options={v.scales.map((x) => ({ value: x.k, label: <span style={{ opacity: x.ok ? 1 : 0.4 }}>{x.k}×</span> }))} />
              {v.scales.some((x) => !x.ok) && <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>结果超过 2K 的倍数不可用</span>}
            </Section>
            <AdvToggle open={adv} onToggle={() => setAdv(!adv)} label="高级设置 · 采样 / 种子 / 调色 / 模型" />
            {adv && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <Rows>
                  <SwitchRow label="随机种子" sub="每次运行使用新的种子" on={sv.randSeed} onChange={(randSeed) => setSv({ randSeed })} />
                  {!sv.randSeed && <TextRow label="种子" value={String(sv.seed)} inputMode="numeric" onSave={(x) => { const n = Number(x.replace(/\D/g, "")); if (Number.isSafeInteger(n) && n <= 1e15) setSv({ seed: n }); }} />}
                  <SelectRow label="采样器" sub="sampler" value={sv.sampler} options={opts(SV_OPTS.sampler)} onChange={(sampler) => setSv({ sampler: sampler as SeedVR2Cfg["sampler"] })} />
                  <SelectRow label="调度器" sub="scheduler" value={sv.scheduler} options={opts(SV_OPTS.scheduler)} onChange={(scheduler) => setSv({ scheduler: scheduler as SeedVR2Cfg["scheduler"] })} />
                  <NumRow label="去噪强度" sub="denoise" value={sv.denoise} min={0} max={1} step={0.05} onChange={(denoise) => setSv({ denoise })} />
                  <SelectRow label="色彩校正" sub="color correction" value={sv.color} options={opts(SV_OPTS.color)} onChange={(color) => setSv({ color: color as SeedVR2Cfg["color"] })} />
                  <SwitchRow label="分块处理" sub="按时间分块，降低显存占用" on={sv.split} onChange={(split) => setSv({ split })} />
                  <NumRow label="分块重叠帧" sub="overlap" value={sv.overlap} min={0} max={16} disabled={!sv.split} onChange={(overlap) => setSv({ overlap })} />
                  <SelectRow label="DiT 模型" value={sv.unet} options={opts(SV_OPTS.unet, svModelLabel)} onChange={(unet) => setSv({ unet: unet as SeedVR2Cfg["unet"] })} />
                  <SelectRow label="VAE" value={sv.vae} options={opts(SV_OPTS.vae, svModelLabel)} onChange={(vae) => setSv({ vae: vae as SeedVR2Cfg["vae"] })} />
                </Rows>
                <button onClick={() => { setSvState(DEF_SV); saveSv(DEF_SV); setScale(null); m.toast("已恢复默认参数"); }} style={{ alignSelf: "flex-start", height: 40, padding: "0 4px", border: 0, background: "none", font: "inherit", fontSize: 13, fontWeight: 700, color: "var(--color-neutral-700)", cursor: "pointer" }}>恢复默认参数</button>
              </div>
            )}
          </>
        )}
      </div>
      <SheetFoot>
        <button className="btn btn-primary" onClick={() => void submitting.once(submit)} disabled={!v.chosen.length || !ok || submitting.busy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}>
          <MIcon name="sparkle" size={17} />{v.chosen.length ? `放大 ${v.chosen.length} 个片段 · ${want}×` : "请选择片段"}
        </button>
      </SheetFoot>
    </>
  );
}
