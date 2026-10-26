"use client";
import { useState } from "react";
import { customRes, dimsLabel, isPresetRes, MP_MAX, MP_MIN, mpOf, RATIOS, RES_PRESETS, videoDims, type Ratio, type Res } from "@/lib/dims";
import type { Video } from "@/lib/types";
import { MOTION_CTX, vMotion, vRefine, type MotionCfg, type RefineCfg } from "@/lib/video-settings";
import { api } from "../../api";
import { outputLabel, resFloor } from "../../vm";
import { useGenerate } from "../generate";
import { MIcon } from "../MIcon";
import { videoSegs } from "../mvm";
import { AdvToggle, Note, NumRow, Rows, Section, SelectRow, SwitchRow } from "../rows";
import { useM } from "../shell";
import { SheetHead, useQueue } from "../ui";
import { specView } from "../video-vm";

/** The ratio's outline in a 28-pixel box (design SHP). */
const shape = (r: string): { width: number; height: number } => {
  const [a, b] = r.split(":").map(Number);
  const k = 28 / Math.max(a, b);
  return { width: Math.round(a * k), height: Math.round(b * k) };
};
const tile = (on: boolean): React.CSSProperties => ({ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, padding: "8px 4px", borderRadius: 12, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)", font: "inherit", color: "inherit", cursor: "pointer" });

/**
 * 输出设置 (design 15, sp): the whole video's ratio, resolution (presets or a pixel count) and, under 高级设置, Motion
 * and Refine. Each change is saved at once. Finished segments that no longer match are counted with 按当前设置重新生成
 * (closure 02); segments generating with the old settings are named too (closure 03).
 */
export function SpecSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const gen = useGenerate();
  const { state } = m;
  const [adv, setAdv] = useState(false);
  const queue = useQueue();
  const video = state.videos.find((v) => v.id === videoId);
  const [mp, setMp] = useState(() => (video && !isPresetRes(video.res) ? mpOf(video.res) : 0.6));
  if (!video) return null;
  const segs = videoSegs(state.segments, video.id);
  const floor = resFloor(segs, state.config);
  const custom = !isPresetRes(video.res);
  const v = specView(video, segs, state.jobs);
  const motion = vMotion(video), refine = vRefine(video);
  const patch = (p: Partial<Pick<Video, "ratio" | "res">> & { motion?: MotionCfg; refine?: RefineCfg }) => m.run(api.patch(`/api/videos/${video.id}`, p));
  // Quick taps queue up, each on the newest settings (m.latest), so one does not undo the last.
  const now = () => m.latest().videos.find((v) => v.id === videoId) ?? video;
  const setMotion = (x: Partial<MotionCfg>) => queue(async () => {
    const next = { ...vMotion(now()), ...x };
    await patch({ motion: { ctx: next.ctx, actx: Math.min(next.actx, next.ctx) } });
  });
  const setRefine = (x: Partial<RefineCfg>) => queue(() => patch({ refine: { ...vRefine(now()), ...x } }));
  const lowest = Math.max(MP_MIN, floor.mp);
  const commitMp = () => { if (custom && customRes(mp) !== video.res) void patch({ res: customRes(mp) }); };
  const gen0 = dimsLabel(videoDims(video.ratio, video.res));
  return (
    <>
      <SheetHead title="输出设置" sub="对整个视频生效，所有片段按此画幅、分辨率与 Motion / Refine 设置生成" onClose={m.closeSheet} done />
      <div className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 16 }}>
        <Section title="画幅">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8 }}>
            {RATIOS.map(({ r, hint }) => {
              const on = video.ratio === r;
              return (
                <button key={r} aria-pressed={on} onClick={() => !on && void patch({ ratio: r as Ratio })} style={{ ...tile(on), minHeight: 86 }}>
                  <span style={{ flex: "none", height: 30, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ ...shape(r), boxSizing: "border-box", border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-neutral-600)"}`, borderRadius: 3 }} />
                  </span>
                  <span style={{ fontSize: 15, fontWeight: 800 }}>{r}</span>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{hint}</span>
                </button>
              );
            })}
          </div>
        </Section>
        <Section title="分辨率">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: 8 }}>
            {RES_PRESETS.map((o) => {
              const on = video.res === o.v;
              const low = o.mp < floor.mp;
              return (
                <button key={o.v} aria-pressed={on} disabled={low} onClick={() => !on && void patch({ res: o.v as Res })} style={{ ...tile(on), minHeight: 58, opacity: low ? 0.4 : 1 }}>
                  <span style={{ fontSize: 14, fontWeight: 800 }}>{o.v}</span><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{o.hint}</span>
                </button>
              );
            })}
            <button aria-pressed={custom} onClick={() => { if (!custom) { const x = Math.max(mp, lowest); setMp(x); void patch({ res: customRes(x) }); } }} style={{ ...tile(custom), minHeight: 58 }}>
              <span style={{ fontSize: 14, fontWeight: 800 }}>自定义</span><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>像素数</span>
            </button>
          </div>
          {custom && (
            <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44 }}>
              <input type="range" aria-label="像素数" min={lowest} max={MP_MAX} step={0.01} value={mp} onChange={(e) => setMp(Number(e.target.value))}
                onPointerUp={commitMp} onKeyUp={commitMp} onBlur={commitMp} style={{ flex: 1, accentColor: "var(--color-accent)" }} />
              <span style={{ flex: "none", minWidth: 64, textAlign: "right", fontWeight: 800, fontSize: 14 }}>{mp.toFixed(2)} MP</span>
            </div>
          )}
          {floor.line && <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-accent-800)" }}>{floor.line}</span>}
          <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-700)" }}>生成尺寸 {gen0}{refine.on ? ` · Refine 后 ${outputLabel(video)}` : ""} · 24 fps</span>
        </Section>
        {segs.some((s) => s.mode === "frames") && <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>首尾帧模式会沿用首帧图片的比例，请确保首帧图片与所选画幅一致。</span>}
        {v.offIds.length > 0 && (
          <>
            <Note>{v.offIds.length} 个已完成片段与当前设置不一致，无法拼接。按当前设置重新生成后才能导出。</Note>
            <button className="btn btn-secondary" onClick={() => { m.closeSheet(); void gen.regen(v.offIds); }} style={{ minHeight: 44, justifyContent: "center", fontSize: 14, gap: 6 }}>
              <MIcon name="sparkle" size={14} />按当前设置重新生成 {v.offIds.length} 个 · 需 {v.offSec} 秒
            </button>
          </>
        )}
        {v.runOff > 0 && <Note>{v.runOff} 个片段正在按修改前的设置生成，完成后同样需要重新生成。</Note>}
        <AdvToggle open={adv} onToggle={() => setAdv(!adv)} label="高级设置 · Motion / Refine" />
        {adv && (
          <>
            <Section title="Motion · 运动衔接">
              <Rows>
                <SelectRow label="参考帧数" sub="引用前一片段尾部的帧；可在片段里单独关闭，第一个片段不衔接" value={String(motion.ctx)} options={MOTION_CTX.map((n) => ({ v: String(n), l: `${n} 帧` }))} onChange={(x) => setMotion({ ctx: Number(x) })} />
                <NumRow label="音频参考帧数" sub="audio context frames" value={motion.actx} min={1} max={motion.ctx} onChange={(actx) => setMotion({ actx })} />
              </Rows>
            </Section>
            <Section title="Refine · 精修放大">
              <Rows>
                <SwitchRow label="Refine 精修放大" sub="生成时在 latent 中放大并精修；SeedVR2 超分请在生成后用「后处理」" on={refine.on} onChange={(on) => setRefine({ on })} />
                <NumRow label="放大倍数" value={refine.scale} min={1} max={2} step={0.25} unit="×" disabled={!refine.on} onChange={(scale) => setRefine({ scale })} />
                <NumRow label="精修步数" value={refine.steps} min={1} max={20} disabled={!refine.on} onChange={(steps) => setRefine({ steps })} />
                <NumRow label="去噪强度" value={refine.denoise} min={0.05} max={1} step={0.05} disabled={!refine.on} onChange={(denoise) => setRefine({ denoise })} />
              </Rows>
            </Section>
          </>
        )}
      </div>
    </>
  );
}
