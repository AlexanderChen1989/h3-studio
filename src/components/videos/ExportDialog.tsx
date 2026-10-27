"use client";
import { useState } from "react";
import { clock } from "@/lib/dims";
import type { ExportRun } from "@/lib/types";
import { downloadUrl, fileUrl } from "@/lib/urls";
import { api } from "../api";
import { useWb } from "../ctx";
import { Corners, Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { PrimaryButton } from "../ui/PrimaryButton";
import { Seg } from "../ui/Seg";
import { exportCheck, exportMusicOptions, isStale, moveItem, MUSIC_DEFAULT, MUSIC_LEVELS, outputLabel, segFps, segIndex, segStatus, TONE_VISUAL } from "../vm";

type Transition = "none" | "fade" | "fadewhite";

export function ExportDialog({ videoId }: { videoId: string }) {
  const { state, close, run } = useWb();
  const video = state.videos.find((v) => v.id === videoId);
  const segs = state.segments.filter((s) => s.videoId === videoId).sort((a, b) => a.position - b.position);
  const [order, setOrder] = useState(() => segs.map((s) => s.id));
  const [selected, setSelected] = useState<string[]>(() => (video ? segs.filter((s, i) => s.status === "done" && !isStale(s, video, i)).map((s) => s.id) : []));
  const [transition, setTransition] = useState<Transition>("none");
  const [musicId, setMusicId] = useState("");
  const [volume, setVolume] = useState<number>(MUSIC_DEFAULT);
  // Reopening the dialog during an export resumes its progress instead of offering a start that would 409.
  const [exportId, setExportId] = useState<string | null>(() => state.exports.find((e) => e.videoId === videoId && e.status === "running")?.id ?? null);
  if (!video) return null;
  const ordered = [...order.filter((id) => segs.some((s) => s.id === id)), ...segs.filter((s) => !order.includes(s.id)).map((s) => s.id)];
  const check = exportCheck(segs, video, ordered.filter((id) => selected.includes(id)));
  const T = transition === "none" ? 0 : 0.5;
  const total = Math.max(0, check.totalSec - T * Math.max(0, check.chosen.length - 1));
  const dims = outputLabel(video);
  const music = exportMusicOptions(state.resources, video);
  const musicOn = music.some((r) => r.id === musicId);
  const run_ = state.exports.find((e) => e.id === exportId);
  const start = async () => {
    const out = await run(api.post<{ export: ExportRun }>(`/api/videos/${videoId}/export`, { segmentIds: check.chosen.map((s) => s.id), transition, ...(musicOn ? { music: { resId: musicId, volume } } : {}) }));
    if (out) setExportId(out.export.id);
  };
  const phase = !run_ ? "idle" : run_.status;
  return (
    <Dialog width={880} onClose={close} style={{ maxHeight: "92vh", overflow: "auto" }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>导出拼接 · {video.name}</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-6)" }}>
        <div style={{ flex: "2 1 420px", display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span style={{ fontSize: 12, color: "var(--color-neutral-700)", marginBottom: 4 }}>勾选已完成的片段并调整顺序，未完成片段不可导出</span>
          {!segs.length && <span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>还没有片段</span>}
          {ordered.map((id, i) => {
            const s = segs.find((x) => x.id === id)!;
            const done = s.status === "done";
            const on = done && selected.includes(id);
            const st = segStatus(s);
            const vis = TONE_VISUAL[st.tone];
            const stale = isStale(s, video, segs.indexOf(s));
            return (
              <div key={id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 10px", borderRadius: 7, border: "1px solid var(--color-divider)", opacity: done ? 1 : 0.5, background: on ? "color-mix(in srgb,var(--color-accent) 6%,transparent)" : "transparent" }}>
                <button onClick={() => setSelected(on ? selected.filter((x) => x !== id) : [...selected, id])} disabled={!done} style={{ width: 18, height: 18, padding: 0, flex: "none", border: "1px solid var(--color-accent)", background: on ? "var(--color-accent)" : "transparent", color: "var(--color-bg)", display: "flex", alignItems: "center", justifyContent: "center", cursor: done ? "pointer" : "not-allowed" }}>{on && <Icon name="check" size={12} />}</button>
                <span style={{ fontFamily: "var(--font-heading)", fontWeight: 600, color: "var(--color-accent-700)", width: 22 }}>{segIndex(segs.indexOf(s))}</span>
                <div style={{ position: "relative", width: 64, flex: "none", aspectRatio: "16/9", background: vis.bg, color: vis.fg, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                  {s.thumb ? <img className="thumb-img" src={fileUrl(s.thumb)!} alt="" /> : <Icon name={done ? "play" : s.mode} size={14} />}
                </div>
                <span style={{ flex: 1, fontSize: 13, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</span>
                <span style={{ fontSize: 11, padding: "1px 5px", border: `1px solid ${stale ? "var(--color-accent)" : "var(--color-divider)"}`, color: stale ? "var(--color-accent-800)" : "var(--color-neutral-700)" }}>{s.genDims ?? "—"}</span>
                <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{s.durationSec}s</span>
                <span className={st.tagClass} style={{ padding: "1px 6px", fontSize: 10 }}>{st.label}</span>
                <button className="btn btn-ghost btn-icon" onClick={() => setOrder(moveItem(ordered, i, -1))} style={{ width: 26, height: 26 }}><Icon name="up" /></button>
                <button className="btn btn-ghost btn-icon" onClick={() => setOrder(moveItem(ordered, i, 1))} style={{ width: 26, height: 26 }}><Icon name="down" /></button>
              </div>
            );
          })}
        </div>
        <div style={{ flex: "1 1 240px", display: "flex", flexDirection: "column", gap: "var(--space-4)", minWidth: 0 }}>
          <div className="blueprint" style={{ padding: "var(--space-3)", display: "flex", flexDirection: "column", gap: 4 }}>
            <Corners />
            <span style={{ fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--color-neutral-600)" }}>成片</span>
            <span style={{ fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 32, lineHeight: 1 }}>{clock(total)}</span>
            <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{check.chosen.length} 个片段</span>
            <div style={{ display: "flex", gap: 2, height: 10, marginTop: 6 }}>{check.chosen.map((s) => <span key={s.id} style={{ flex: s.durationSec, background: "var(--color-accent)" }} />)}</div>
          </div>
          <div className="field"><label>输出（视频全局设置）</label>
            <div style={{ fontSize: 14, fontWeight: 500 }}>{video.ratio} · {dims}</div>
            {check.mismatch && <div style={{ marginTop: 6, padding: "10px 12px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, lineHeight: 1.45 }}>标记的片段分辨率与视频全局设置不一致，无法拼接。请取消勾选，或按当前设置重新生成。</div>}
            {check.fpsMismatch && <div style={{ marginTop: 6, padding: "10px 12px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, lineHeight: 1.45 }}>
              所选片段帧率不一致：{check.chosen.map((s) => `「${s.name}」${segFps(s)} fps`).join("，")}。请给其余片段也做插帧（后处理），或只选同一帧率的片段。</div>}
          </div>
          <div className="field"><label>片段转场</label>
            <Seg<Transition> value={transition} onChange={setTransition} options={[{ value: "none", label: "无" }, { value: "fade", label: "淡入淡出" }, { value: "fadewhite", label: "闪白" }]} />
          </div>
          {/* 2026-10-27: music generated by H3 together with the voices comes out noisy, so it is mixed in here. */}
          <div className="field"><label>背景音乐（可选）</label>
            <select className="input" value={musicOn ? musicId : ""} onChange={(e) => setMusicId(e.target.value)} disabled={!music.length} style={{ minHeight: 34, fontSize: 13 }}>
              <option value="">不加</option>
              {music.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            {musicOn && <div style={{ marginTop: 6 }}><Seg<number> small value={volume} onChange={setVolume} options={MUSIC_LEVELS.map((l) => ({ value: l.v, label: l.l }))} /></div>}
            <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>
              {music.length ? "循环铺满成片、结尾淡出，有人声时自动压低。用了音色的片段，提示词里别写背景音乐，在这里加更干净。" : "关联资源包里还没有音频：上传一段音乐到资源包后可在这里选。"}
            </span>
          </div>
          {phase === "idle" && <PrimaryButton className="btn-block" onClick={start} disabled={check.blocked}><Icon name="download" />拼接并导出 MP4</PrimaryButton>}
          {phase === "running" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--color-accent-700)" }}>
              <span>拼接中 · {Math.round(run_!.progress)}%</span>
              <span style={{ height: 3, background: "var(--color-accent-200)", position: "relative" }}><span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${run_!.progress}%`, background: "var(--color-accent)" }} /></span>
            </div>
          )}
          {phase === "done" && run_?.file && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--color-accent-700)" }}><Icon name="check" />导出完成</span>
              <span style={{ fontSize: 12, color: "var(--color-neutral-700)", wordBreak: "break-all" }}>{run_.file.split("/").pop()} · {clock(total)}</span>
              <a className="btn btn-primary" href={downloadUrl(run_.file, `${video.name}.mp4`)}><Icon name="download" />下载</a>
              <button className="btn btn-ghost" onClick={() => setExportId(null)} style={{ fontSize: 12 }}>重新导出</button>
            </div>
          )}
          {phase === "failed" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12 }}>
              <span style={{ color: "var(--color-accent-800)" }}>导出失败</span>
              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 11, color: "var(--color-neutral-700)", maxHeight: 120, overflow: "auto" }}>{run_?.error}</pre>
              <button className="btn btn-secondary" onClick={() => setExportId(null)}>重试</button>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
