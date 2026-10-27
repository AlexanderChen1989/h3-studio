"use client";
import { useState } from "react";
import { clock, isPresetRes } from "@/lib/dims";
import type { Transition } from "@/lib/export";
import { featureOn } from "@/lib/recipes";
import type { ExportRun } from "@/lib/types";
import { api } from "../../api";
import { exportMusicOptions, MUSIC_DEFAULT, MUSIC_LEVELS, outputLabel } from "../../vm";
import { MIcon } from "../MIcon";
import { useGenerate } from "../generate";
import { segStale, segView, videoSegs } from "../mvm";
import { CheckBox, Note } from "../rows";
import { toggleAll } from "../tools-vm";
import { exportDefaults, exportView } from "../video-vm";
import { useM } from "../shell";
import { DANGER, MSeg, SheetHead, useOnce, useQueue } from "../ui";

/** An action list (design mo): title, a line, and rows; a disabled row is dimmed. */
export function ActionList({ title, sub, items }: { title: string; sub: string; items: { label: string; icon: string; on: () => void; danger?: boolean; disabled?: boolean }[] }) {
  return (
    <>
      <div style={{ flex: "none", padding: "4px 16px 10px", display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontWeight: 800, fontSize: 17 }}>{title}</span>
        <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{sub}</span>
      </div>
      <div style={{ flex: "none", margin: "0 16px 8px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)", overflow: "hidden" }}>
        {items.map((a, i) => (
          <button key={a.icon} onClick={a.on} disabled={a.disabled}
            style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 54, padding: "0 16px", border: 0, borderTop: i ? "1px solid var(--color-divider)" : 0, background: "none", font: "inherit", fontSize: 16, color: a.danger ? DANGER : "var(--color-text)", textAlign: "left", cursor: "pointer", opacity: a.disabled ? 0.4 : 1 }}>
            <MIcon name={a.icon} size={20} />{a.label}
          </button>
        ))}
      </div>
    </>
  );
}

/** 视频操作 (design vmore): 导出拼接, 后处理, 输出设置, 关联资源包, 删除视频 (two taps; 撤销 for 4.5 s, closure 10). */
export function VideoMoreSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const video = m.state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const segs = videoSegs(m.state.segments, videoId);
  const running = segs.filter((s, i) => ["running", "queued"].includes(segView(s, video, i, m.state.jobs).k)).length;
  const del = () => m.armOr("delvid", () => {
    m.deferDelete({ id: videoId, url: `/api/videos/${videoId}`, text: `已删除「${video.name}」${running ? ` · ${running} 个生成将终止` : ""}` });
    m.go("/mobile");
  });
  return (
    <ActionList title={video.name} sub={`${segs.length} 个片段`} items={[
      { label: "导出拼接", icon: "download", on: () => m.openSheet({ k: "export", videoId }) },
      { label: "后处理 · SeedVR2 超分", icon: "sparkle", on: () => m.openSheet({ k: "post", videoId }) },
      { label: "输出设置", icon: "sliders", on: () => m.openSheet({ k: "spec", videoId }) },
      { label: "关联资源包", icon: "pkg", on: () => m.openSheet({ k: "link", videoId }) },
      { label: m.arm === "delvid" ? (running ? `${running} 个片段生成中 · 再点一次全部终止并删除` : "再点一次确认删除") : "删除视频", icon: "trash", danger: true, on: del },
    ]} />
  );
}

/** 关联资源包 (design lk): linked packs come first in the material picker; any pack's materials can still be used. */
export function LinkSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const queue = useQueue();
  const video = m.state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  // Quick taps queue up against the newest packIds (m.latest), so a second tap does not undo the first.
  const toggle = (packId: string) => queue(async () => {
    const ids = m.latest().videos.find((v) => v.id === videoId)?.packIds;
    if (ids) await m.run(api.patch(`/api/videos/${videoId}`, { packIds: ids.includes(packId) ? ids.filter((x) => x !== packId) : [...ids, packId] }));
  });
  return (
    <>
      <SheetHead title="关联资源包" sub="关联的资源包排在素材面板前面；未关联的素材也能直接引用" onClose={m.closeSheet} done />
      <div className="m-scroll" style={{ margin: "0 16px 8px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)" }}>
        {m.state.packs.map((p, i) => {
          const on = video.packIds.includes(p.id);
          const n = m.state.resources.filter((r) => r.packId === p.id).length;
          return (
            <button key={p.id} role="checkbox" aria-checked={on} onClick={() => toggle(p.id)} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 60, padding: "8px 14px", border: 0, borderTop: i ? "1px solid var(--color-divider)" : 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
              <span style={{ flex: "none", width: 24, height: 24, boxSizing: "border-box", borderRadius: 7, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-neutral-400)"}`, background: on ? "var(--color-accent)" : "transparent", color: "var(--color-surface)", display: "flex", alignItems: "center", justifyContent: "center" }}>{on && <MIcon name="check" size={15} w={2.4} />}</span>
              <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>{p.name}</span>
                <span style={{ fontSize: 12, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{n} 个素材{p.description ? ` · ${p.description}` : ""}</span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

const TRANSITIONS: { value: Transition; label: string }[] = [{ value: "none", label: "无" }, { value: "fade", label: "淡入淡出" }, { value: "fadewhite", label: "闪白" }];
/** The transition picked last, kept while the app is open (design exp.trans). */
let lastTransition: Transition = "none";
const mini: React.CSSProperties = { flex: "none", width: 40, height: 44, padding: 0, border: 0, background: "none", color: "var(--color-neutral-700)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" };

/**
 * 导出拼接 (design 16, ex): check segments and put them in order (↑ ↓), pick a transition; segments that no longer
 * match the video are stopped here with 取消勾选 / 重新生成 (closure 02); 已修改 ones export their earlier take.
 */
export function ExportSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const gen = useGenerate();
  const { state } = m;
  const video = state.videos.find((v) => v.id === videoId);
  const segs = video ? videoSegs(state.segments, videoId) : [];
  const [sel, setSel] = useState<Record<string, boolean>>(() => (video ? exportDefaults(video, segs) : {}));
  const [order, setOrder] = useState<string[]>(() => segs.map((s) => s.id));
  const [transition, setTransitionState] = useState<Transition>(() => lastTransition);
  const setTransition = (t: Transition) => { lastTransition = t; setTransitionState(t); };
  const [musicId, setMusicId] = useState("");
  const [volume, setVolume] = useState<number>(MUSIC_DEFAULT);
  const starting = useOnce();
  if (!video) return null;
  const x = exportView({ video, segs, takes: state.takes, order, sel, transition, rewriteOn: featureOn(state.config, "rewrite"), rwStale: (s) => segStale(s, state).length > 0 });
  const running = state.exports.some((e) => e.videoId === videoId && e.status === "running");
  const music = exportMusicOptions(state.resources, video);
  const musicOn = music.some((r) => r.id === musicId);
  const move = (id: string, by: -1 | 1) => {
    const o = [...x.order];
    const i = o.indexOf(id), j = i + by;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    setOrder(o);
  };
  const start = async () => {
    const out = await m.run(api.post<{ export: ExportRun }>(`/api/videos/${videoId}/export`, { segmentIds: x.chosen, transition, ...(musicOn ? { music: { resId: musicId, volume } } : {}) }));
    if (!out) return;
    m.closeSheet();
    m.toast(`导出已开始 · ${x.chosen.length} 个片段`, { label: "查看", fn: () => m.go("/mobile/tasks") });
  };
  const chosenSegs = x.chosen.map((id) => segs.find((s) => s.id === id)!);
  return (
    <>
      <SheetHead title="导出拼接" sub={`${video.ratio} · ${isPresetRes(video.res) ? video.res : `自定义 ${video.res}`} · ${outputLabel(video)} · 已选 ${x.chosen.length} 个`} onClose={m.closeSheet} />
      <div style={{ flex: "none", margin: "0 16px 8px", display: "flex", gap: 2, height: 8, borderRadius: 4, overflow: "hidden", background: "var(--color-neutral-200)" }}>
        {chosenSegs.map((s) => <span key={s.id} style={{ flex: s.durationSec, background: "var(--color-accent)" }} />)}
      </div>
      <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 8, padding: "0 10px 4px 16px" }}>
        <span style={{ flex: 1, fontSize: 12, color: "var(--color-neutral-600)" }}>勾选并调整顺序 · 未完成的片段不可导出</span>
        <button className="m-link" onClick={() => setSel(toggleAll(x.okIds, sel))} style={{ flex: "none", height: 36, padding: "0 6px", fontSize: 13, fontWeight: 800 }}>{x.allOn ? "全不选" : "全选可导出"}</button>
      </div>
      <div className="m-scroll" style={{ margin: "0 16px" }}>
        <div className="m-rows">
          {x.rows.map((r, i) => (
            <div key={r.id} style={{ display: "flex", alignItems: "center", background: r.bad && r.on ? `color-mix(in srgb,${DANGER} 8%,transparent)` : "transparent", opacity: r.done ? 1 : 0.5 }}>
              <button role="checkbox" aria-checked={r.on} disabled={!r.done} onClick={() => setSel({ ...sel, [r.id]: !r.on })}
                style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 10, minHeight: 56, padding: "6px 4px 6px 14px", border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: r.done ? "pointer" : "default" }}>
                <CheckBox on={r.on} />
                <span style={{ flex: "none", fontWeight: 800, fontSize: 13, color: "var(--color-accent-700)" }}>{r.idx}</span>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                  <span style={{ fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
                  <span style={{ fontSize: 11, color: r.danger ? DANGER : "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.note}</span>
                </span>
              </button>
              <button onClick={() => move(r.id, -1)} aria-label="前移" style={{ ...mini, opacity: i === 0 ? 0.3 : 1 }}><MIcon name="up" size={18} /></button>
              <button onClick={() => move(r.id, 1)} aria-label="后移" style={{ ...mini, marginRight: 4, opacity: i === x.rows.length - 1 ? 0.3 : 1 }}><MIcon name="down" size={18} /></button>
            </div>
          ))}
        </div>
      </div>
      <div style={{ flex: "none", display: "flex", flexDirection: "column", gap: 6, padding: "10px 16px 6px", borderTop: "1px solid var(--color-divider)", marginTop: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: "none", fontSize: 13, fontWeight: 700, color: "var(--color-neutral-700)" }}>片段转场</span>
          <MSeg value={transition} onChange={setTransition} options={TRANSITIONS} style={{ flex: 1 }} />
        </div>
        {music.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ flex: "none", fontSize: 13, fontWeight: 700, color: "var(--color-neutral-700)" }}>背景音乐</span>
            <select className="m-field" aria-label="背景音乐" value={musicOn ? musicId : ""} onChange={(e) => setMusicId(e.target.value)} style={{ flex: 1, minWidth: 0, minHeight: 40, padding: "0 8px", fontSize: 14 }}>
              <option value="">不加</option>
              {music.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            {musicOn && <MSeg small value={volume} onChange={setVolume} options={MUSIC_LEVELS.map((l) => ({ value: l.v, label: l.l }))} />}
          </div>
        )}
        {x.badIds.length > 0 && (
          <>
            <Note tone="danger">{x.badIds.length} 个勾选的片段与视频当前设置不一致，无法拼接。取消勾选，或按当前设置重新生成。</Note>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-secondary" onClick={() => setSel({ ...sel, ...Object.fromEntries(x.badIds.map((id) => [id, false])) })} style={{ flex: 1, minHeight: 42, justifyContent: "center", fontSize: 13, padding: "0 8px" }}>取消勾选这些片段</button>
              <button className="btn btn-secondary" onClick={() => { m.closeSheet(); void gen.regen(x.badIds); }} style={{ flex: 1, minHeight: 42, justifyContent: "center", fontSize: 13, gap: 5, padding: "0 8px" }}><MIcon name="sparkle" size={14} />重新生成 {x.badIds.length} 个</button>
            </div>
          </>
        )}
        {x.modN > 0 && <Note>{x.modN} 个片段在生成后改过参数，导出用的是改动前的成片。</Note>}
        {x.blocked && !x.badIds.length && <span style={{ fontSize: 12, textAlign: "center", color: "var(--color-neutral-700)" }}>{x.blocked}</span>}
        <button className="btn btn-primary" onClick={() => void starting.once(start)} disabled={!!x.blocked || running || starting.busy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}>
          <MIcon name="download" size={18} />{running ? "正在导出…" : `开始导出 · ${clock(x.totalSec)}`}
        </button>
        <span style={{ fontSize: 11, textAlign: "center", color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{video.name}.mp4 · 完成后可在「任务」下载</span>
      </div>
    </>
  );
}
