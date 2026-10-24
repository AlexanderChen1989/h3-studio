"use client";
import { useEffect, useState } from "react";
import { clock, dimsLabel } from "@/lib/dims";
import { TYPE_LABEL } from "@/lib/labels";
import type { ActiveJob, Resource, ResourceType } from "@/lib/types";
import { downloadUrl, fileUrl } from "@/lib/urls";
import { scaleDims, SV_OPTS, svModelLabel, UP_MAX_SIDE, UP_SCALES, upscaleFits } from "@/lib/video-settings";
import { api } from "../api";
import { useWb } from "../ctx";
import { AudioBars } from "../ui/AudioBars";
import { CopyButton } from "../ui/CopyButton";
import { EditableText } from "../ui/EditableText";
import { Dialog } from "../ui/Dialog";
import { Icon, Spinner } from "../ui/Icon";
import { LIVE } from "../ui/live";
import { Seg } from "../ui/Seg";
import { TYPE_VISUAL, typeIcon } from "../ui/Thumb";
import { useAudio } from "../ui/useAudio";
import { previewFacts, pseudoBars, resourceLive, resourceUsage, segRefs, voiceUses } from "../vm";
import { VoiceDescHint } from "../voices/VoiceTags";

const KV_LABEL: React.CSSProperties = { fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--color-neutral-600)" };
/** Long free text scrolls inside its own box (about 8 lines) instead of stretching the dialog. */
const KV_SCROLL: React.CSSProperties = { maxHeight: 168, overflowY: "auto", overscrollBehavior: "contain", padding: "6px 8px", background: "var(--color-neutral-100)", border: "1px solid var(--color-divider)" };

export function PreviewDialog({ resId }: { resId: string }) {
  const { state, view, close, run, pickResource } = useWb();
  const audio = useAudio();
  const r = state.resources.find((x) => x.id === resId);
  if (!r) return null;
  const pack = state.packs.find((p) => p.id === r.packId);
  const usedIn = resourceUsage(r.id, state.videos, state.segments, state.subjects);
  const job = state.jobs.find((j) => j.targetId === r.id);
  const cur = view.v === "video" ? (state.segments.find((s) => s.id === view.seg && s.videoId === view.id) ?? state.segments.find((s) => s.videoId === view.id)) : undefined;
  // A 音色 joins a segment through a picture's 选择音色, or from the resource panel (design 2026-10-25).
  const canAdd = !!pickResource && !!cur && r.status === "ready" && r.type !== "voice" && (cur.mode === "ref" || (cur.mode === "frames" && r.type === "image")) && !segRefs(cur).includes(r.id);
  const vis = TYPE_VISUAL[r.type];
  const remove = async () => {
    if (!confirm(usedIn.length ? `「${r.name}」被 ${usedIn.length} 个片段引用，删除后将从这些片段中移除。确定删除？` : `删除「${r.name}」？`)) return;
    audio.stop();
    if (await run(api.del(`/api/resources/${r.id}`), `已删除 ${r.name}`)) close();
  };
  return (
    <Dialog width={960} onClose={() => { audio.stop(); close(); }} style={{ maxHeight: "92vh", overflow: "auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
        <span className="tag tag-accent">{TYPE_LABEL[r.type]}</span>
        <span className="dialog-title" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
        <button className="btn btn-ghost btn-icon" onClick={() => { audio.stop(); close(); }}><Icon name="x" /></button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-6)" }}>
        <div style={{ flex: "2 1 420px", minWidth: 0 }}>
          <div style={{ position: "relative", aspectRatio: "16/9", background: r.type === "image" && r.file ? "var(--color-neutral-100)" : vis.bg, color: vis.fg, display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid var(--color-divider)", overflow: "hidden" }}>
            {r.status === "ready" && r.type === "image" && r.file && <img src={fileUrl(r.file)!} alt={r.name} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />}
            {r.status === "ready" && r.type === "video" && r.file && <video src={fileUrl(r.file)!} poster={fileUrl(r.thumb) ?? undefined} controls style={{ width: "100%", height: "100%", background: "#000" }} />}
            {r.status === "ready" && (r.type === "audio" || r.type === "voice") && (
              <div style={{ display: "flex", alignItems: "center", gap: 14, width: "84%" }}>
                <button className="btn btn-secondary btn-icon" onClick={() => audio.toggle(r.id, fileUrl(r.file))} style={{ flex: "none", background: "var(--color-bg)" }}><Icon name={audio.playingId === r.id ? "pause" : "play"} /></button>
                <AudioBars peaks={r.meta.peaks?.length ? r.meta.peaks : pseudoBars(r.id, 48)} progress={audio.playingId === r.id ? audio.progress : 0} height={96} gap={3} />
                <span style={{ fontSize: 12 }}>{r.durationSec ? clock(r.durationSec) : ""}</span>
              </div>
            )}
            {r.status !== "ready" && <Icon name={r.status === "failed" ? "x" : typeIcon(r.type)} size={56} />}
            {r.status === "generating" && <LiveView type={r.type} job={job} />}
          </div>
          {/* Design v26: the facts sit under the preview in a grid; long text (prompt, script, error) takes a whole row. */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: "var(--space-3) var(--space-4)", marginTop: "var(--space-4)" }}>
            {previewFacts(r, pack?.name ?? "—").map((k) => (
              <div key={k.k} style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, ...(k.scroll ? { gridColumn: "1 / -1" } : null) }}>
                <span style={KV_LABEL}>{k.k}</span>
                <div style={{ position: "relative" }}>
                  <span style={{ display: "block", fontSize: 13, wordBreak: "break-word", whiteSpace: "pre-wrap", ...(k.scroll ? KV_SCROLL : null), ...(k.copy ? { paddingRight: 34 } : null) }}>{k.v}</span>
                  {k.copy && <CopyButton text={k.v} what={k.k} />}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ flex: "1 1 240px", display: "flex", flexDirection: "column", gap: "var(--space-3)", minWidth: 0 }}>
          {r.type === "image" && r.status === "ready" && <UpscaleCard r={r} />}
          {r.type === "image" && r.status === "ready" && <ImageDescription id={r.id} text={r.description} />}
          {r.type === "voice" ? <VoiceDescription id={r.id} text={r.description} /> : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={KV_LABEL}>被引用于</span>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                {usedIn.map((u) => <span key={u} className="tag tag-accent">{u}</span>)}
                {!usedIn.length && <span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>尚未被任何片段引用</span>}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={remove} style={{ marginRight: "auto", color: "var(--color-neutral-700)" }}><Icon name="trash" />删除</button>
        {r.file && r.status === "ready" && <a className="btn btn-secondary" href={downloadUrl(r.file, r.name)}><Icon name="download" />下载</a>}
        {canAdd && <button className="btn btn-primary" onClick={() => { pickResource!(r.id); close(); }}><Icon name="plus" />加入当前片段</button>}
      </div>
    </Dialog>
  );
}

/** Design v10: ComfyUI's per-step preview while the resource generates (waiting state until sampling starts). */
function LiveView({ type, job }: { type: ResourceType; job?: ActiveJob }) {
  const progress = Math.round(job?.progress ?? 0);
  const p = job?.preview;
  const src = p && job ? `/api/jobs/${job.id}/preview?at=${p.at}` : null;
  const l = resourceLive(progress, p);
  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: LIVE.stage, color: LIVE.text, display: "flex", alignItems: "center", justifyContent: "center" }}>
      {l.wait && <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, fontSize: 13 }}><Spinner size={28} /><span>等待 ComfyUI 返回预览…</span></div>}
      {!l.wait && (
        <>
          {src && <img src={src} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />}
          {!src && (
            <>
              <div style={{ position: "absolute", left: "14%", right: "14%", top: "12%", bottom: "22%", background: LIVE.block, filter: l.blur, opacity: l.opacity, transition: "filter .35s,opacity .35s" }} />
              <div style={{ position: "relative", filter: l.blur, opacity: l.opacity, transition: "filter .35s" }}><Icon name={typeIcon(type)} size={56} /></div>
            </>
          )}
          <span style={{ position: "absolute", right: 10, top: 10, display: "flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 6, background: LIVE.bar, color: "#fff", fontSize: 11, fontWeight: 700, letterSpacing: ".06em" }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: LIVE.dot }} />LIVE · ComfyUI 预览
          </span>
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", flexDirection: "column", gap: 6, padding: "8px 12px 10px", background: LIVE.bar, color: "#fff", fontSize: 11 }}>
            <div style={{ display: "flex", gap: 10 }}><span>{l.step}</span><span style={{ marginLeft: "auto" }}>{progress}%</span></div>
            <span style={{ height: 2, background: "color-mix(in srgb,#fff 35%,transparent)", position: "relative" }}>
              <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${progress}%`, background: LIVE.dot }} />
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/** 图片描述 (design v16): editable; AI uses what the box says as requirements. */
function ImageDescription({ id, text }: { id: string; text: string }) {
  const { state, run, describing, describeRes } = useWb();
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  const busy = !!describing[id];
  const model = state.config.rwModel || state.config.models[0]?.name || "Vision";
  const has = !!draft.trim();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ ...KV_LABEL, flex: 1 }}>图片描述</span>
        <button className="btn btn-ghost" onClick={() => void describeRes(id, draft)} disabled={busy}
          title={has ? "以输入框内容作为要求，结合图片重新生成描述（覆盖当前内容）" : "输入框为空：直接基于图片生成描述"} style={{ fontSize: 12, padding: "2px 8px", minHeight: 26 }}>
          <Icon name="sparkle" size={13} />{busy ? "识图中…" : has ? "AI 参考输入重新描述" : "AI 识图生成描述"}
        </button>
      </div>
      <div style={{ position: "relative" }}>
        <EditableText key={id} multiline value={text} delayMs={700} onDraft={setDraft} onCommit={(description) => run(api.patch(`/api/resources/${id}`, { description }))}
          placeholder="身份保留要点：轮廓、比例、配色、标志特征…" className="input" style={{ minHeight: 72, fontSize: 12, width: "100%" }} />
        {busy && (
          <div style={{ position: "absolute", inset: 0, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 82%,transparent)", fontSize: 12, color: "var(--color-accent-700)" }}>
            <Spinner size={14} />{model} {has ? "参考输入内容 + 识图中…" : "识图中…"}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 音色描述 (design 2026-10-25): written into H3 prompts next to the clip, so it is edited here; and the segments that
 * use the 音色 (a picture's 音色, or the 音色 itself among the references), by video.
 */
function VoiceDescription({ id, text }: { id: string; text: string }) {
  const { state, run, go, close } = useWb();
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  const uses = voiceUses(id, state.videos, state.segments, state.resources);
  const empty = !draft.trim();
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={KV_LABEL}>音色描述 · 写进 H3 提示词</span>
        <EditableText key={id} multiline value={text} delayMs={700} onDraft={setDraft} onCommit={(description) => run(api.patch(`/api/resources/${id}`, { description }))}
          placeholder="写清性别、年龄、音高、质感和说话习惯，例如：七十多岁的老爷爷，声音非常低沉沙哑，语速缓慢，带着气声" className="input"
          style={{ minHeight: 84, fontSize: 12, width: "100%", borderColor: empty ? "var(--color-danger,#b4443c)" : undefined }} />
        {empty && <span style={{ display: "flex", alignItems: "flex-start", gap: 4, fontSize: 11, lineHeight: 1.45, color: "var(--color-danger,#b4443c)" }}><span style={{ flex: "none", marginTop: 1 }}><Icon name="warn" size={12} /></span>描述为空。只靠参考音频时贴近度会下降，建议补写性别、年龄、音高和质感。</span>}
        <VoiceDescHint desc={draft} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={KV_LABEL}>使用这个音色的片段</span>
        {uses.map(({ video, uses: list }) => (
          <div key={video.id} style={{ display: "flex", flexDirection: "column", gap: 5, padding: "8px 10px", borderRadius: 7, border: "1px solid var(--color-divider)", background: "var(--color-surface)" }}>
            <button className="hov-accent" onClick={() => { close(); go({ v: "video", id: video.id }); }} title="打开视频" style={{ display: "flex", alignItems: "center", gap: 6, padding: 0, border: 0, background: "none", font: "inherit", fontSize: 12, fontWeight: 700, color: "var(--color-text)", cursor: "pointer", textAlign: "left" }}><Icon name="film" size={14} />{video.name}</button>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{list.map((u) => <span key={u} className="tag tag-accent" style={{ fontSize: 11 }}>{u}</span>)}</div>
          </div>
        ))}
        {!uses.length && <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>尚未使用。在引用模式片段里给图片选择这个音色，或把音色直接加入引用素材后，会显示在这里。</span>}
        {uses.length > 1 && <span style={{ fontSize: 11, lineHeight: 1.45, color: "var(--color-neutral-600)" }}>用在 {uses.length} 个视频中 · 修改描述会影响这些视频之后的改写</span>}
      </div>
    </>
  );
}

const UP_KEY = "h3studio-img-up";
type UpCfg = { model: (typeof SV_OPTS.unet)[number]; scale: number; color: (typeof SV_OPTS.color)[number] };
/**
 * Defaults follow utility_seedvr2_7b_int8_upscale_image (7B int8, lab); the last choices stay in this browser
 * (localStorage), like 后处理's parameters.
 */
function loadUp(): UpCfg {
  const def: UpCfg = { model: "seedvr2/seedvr2_7b_int8_convrot.safetensors", scale: 2, color: "lab" };
  try {
    const x = JSON.parse(localStorage.getItem(UP_KEY) ?? "{}") as Partial<UpCfg>;
    return {
      model: SV_OPTS.unet.find((m) => m === x.model) ?? def.model,
      scale: UP_SCALES.find((k) => k === x.scale) ?? def.scale,
      color: SV_OPTS.color.find((c) => c === x.color) ?? def.color,
    };
  } catch {
    return def;
  }
}

/** 超分 · SeedVR2 (design v25): upscale this image into a new one listed right after it; the original stays. */
function UpscaleCard({ r }: { r: Resource }) {
  const { run } = useWb();
  const [cfg, setCfgState] = useState<UpCfg>(loadUp);
  const [submitting, setSubmitting] = useState(false);
  const setCfg = (x: Partial<UpCfg>) => {
    const next = { ...cfg, ...x };
    setCfgState(next);
    try { localStorage.setItem(UP_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const src = r.width && r.height ? { width: r.width, height: r.height } : null;
  const fits = (k: number) => !!src && upscaleFits(src, k);
  // Each 超分 queues another job (as in ComfyUI), also while earlier ones of this image run: only the submit itself blocks.
  const busy = submitting;
  const submit = async () => {
    if (busy || !fits(cfg.scale)) return;
    setSubmitting(true);
    await run(api.post(`/api/resources/${r.id}/upscale`, cfg), `已提交 SeedVR2 超分 ×${cfg.scale}，完成后放在原图旁`);
    setSubmitting(false);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--color-divider)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ ...KV_LABEL, flex: 1 }}>超分 · SeedVR2</span>
        <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>
          {src ? dimsLabel(src) : "—"} → <b style={{ color: "var(--color-accent-800)" }}>{src ? dimsLabel(scaleDims(src, cfg.scale)) : "—"}</b>
        </span>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <div className="field" style={{ flex: 2, minWidth: 0 }}>
          <label>模型</label>
          <select className="input" value={cfg.model} onChange={(e) => setCfg({ model: e.target.value as UpCfg["model"] })} disabled={busy} style={{ fontSize: 12 }}>
            {SV_OPTS.unet.map((m) => <option key={m} value={m}>{svModelLabel(m)}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: 1, minWidth: 0 }}>
          <label title="color_correction_method：放大后对照原图调色">调色</label>
          <select className="input" value={cfg.color} onChange={(e) => setCfg({ color: e.target.value as UpCfg["color"] })} disabled={busy} style={{ fontSize: 12 }}>
            {SV_OPTS.color.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Seg small value={cfg.scale} onChange={(scale) => setCfg({ scale })} optStyle={{ padding: "3px 10px" }}
          options={UP_SCALES.map((k) => ({ value: k, label: `×${k}`, disabled: !fits(k), title: fits(k) ? undefined : `放大后最长边超过 ${UP_MAX_SIDE} 像素` }))} />
        <button className="btn btn-secondary" onClick={() => void submit()} disabled={busy || !fits(cfg.scale)} style={{ marginLeft: "auto", flex: "none", whiteSpace: "nowrap", fontSize: 12, minHeight: 30, padding: "4px 10px", gap: 6 }}>
          {busy ? <><Spinner size={14} />提交中…</> : <><Icon name="sparkle" size={14} />超分</>}
        </button>
      </div>
      <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>结果另存为新图片，放在原图旁，原图保留。每次随机种子。</span>
    </div>
  );
}
