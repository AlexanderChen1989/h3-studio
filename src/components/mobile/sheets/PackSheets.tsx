"use client";
import { useRef, useState } from "react";
import { clock } from "@/lib/dims";
import { SOURCE_LABEL } from "@/lib/labels";
import type { Pack, Resource } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../../api";
import { pseudoBars, resampleBars } from "../../vm";
import { MIcon, Spin } from "../MIcon";
import { resourceUses, targetHref } from "../mvm";
import { SheetFoot } from "../rows";
import { useM, type Sheet } from "../shell";
import { newPackIssue } from "../tools-vm";
import { DANGER, SheetHead, TYPE_VIS, useDraft, useOnce } from "../ui";
import { ActionList } from "./VideoSheets";

const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
const label: React.CSSProperties = { fontSize: 12, fontWeight: 800, color: "var(--color-neutral-700)" };

/**
 * 添加到「资源包」 (design up, round 3): 拍照 (手机拍摄), 从相册选择 (images and videos, several at once), 录制音色,
 * 上传音色文件, AI 设计音色, AI 生成图片. Files show as 上传中 tiles in the pack until they land.
 */
export function UploadSheet({ packId }: { packId: string }) {
  const m = useM();
  const cam = useRef<HTMLInputElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const pack = m.state.packs.find((p) => p.id === packId);
  if (!pack) return null;
  const upload = async (files: File[], source?: "camera") => {
    if (!files.length) return;
    m.closeSheet();
    const tiles = m.addUploads(packId, files.map((f) => f.name));
    try {
      const uploads = [];
      for (const f of files) uploads.push({ ...(await api.upload(f)), ...(source ? { source } : {}) });
      const { resources } = await api.post<{ resources: Resource[] }>(`/api/packs/${packId}/resources`, { uploads });
      await m.refresh();
      m.toast(`${resources.length} 个文件已上传到「${pack.name}」${resources.some((r) => r.type === "image") ? " · 可补写图片描述" : ""}`);
    } catch (e) {
      await m.refresh();
      m.toast((e as Error).message);
    } finally {
      m.doneUploads(tiles);
    }
  };
  const items = [
    { label: "拍照", sub: "用相机拍一张，直接存入资源包", icon: "camera", on: () => cam.current?.click() },
    { label: "从相册选择", sub: "图片或视频，可多选", icon: "image", on: () => album.current?.click() },
    { label: "录制音色", sub: "录一段参考音频，写上音色描述", icon: "mic", on: () => m.openSheet({ k: "record", packId }) },
    { label: "上传音色文件", sub: "参考音频 + 音色描述", icon: "audio", on: () => m.openSheet({ k: "vupload", packId }) },
    { label: "AI 设计音色", sub: "描述想要的声音，生成 3 个候选试听", icon: "sparkle", on: () => m.openSheet({ k: "vdesign", packId }) },
    { label: "AI 生成图片", sub: "文生图或引用编辑，结果存入本资源包", icon: "image", on: () => m.openSheet({ k: "ai", packId }) },
  ];
  return (
    <>
      <div style={{ flex: "none", padding: "4px 16px 10px", display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontWeight: 800, fontSize: 19 }}>添加到「{pack.name}」</span>
        <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>上传、拍摄、录制或用 AI 生成；音色需写描述后保存</span>
      </div>
      <div className="m-scroll" style={{ margin: "0 16px 8px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)" }}>
        {items.map((a, i) => (
          <button key={a.label} onClick={a.on} style={{ display: "flex", alignItems: "center", gap: 14, minHeight: 62, padding: "0 16px", border: 0, borderTop: i ? "1px solid var(--color-divider)" : 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
            <span style={{ flex: "none", width: 38, height: 38, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-700)" }}><MIcon name={a.icon} size={20} /></span>
            <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 1 }}><span style={{ fontSize: 16, fontWeight: 700 }}>{a.label}</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{a.sub}</span></span>
          </button>
        ))}
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void upload(f, "camera"); }} />
      <input ref={album} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void upload(f); }} />
    </>
  );
}

/** 新建资源包 (design 23, np): a name not used yet and an optional description; then straight into 添加. */
export function NewPackSheet() {
  const m = useM();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const creating = useOnce();
  const issue = newPackIssue(name, m.state.packs);
  const create = async () => {
    const out = await m.run(api.post<{ pack: Pack }>("/api/packs", { name: name.trim() }));
    if (!out) return;
    if (desc.trim()) await m.run(api.patch(`/api/packs/${out.pack.id}`, { description: desc.trim() }));
    m.go(`/mobile/packs/${out.pack.id}?add=1`);
    m.toast(`已创建「${name.trim()}」 · 现在添加素材`);
  };
  const field: React.CSSProperties = { width: "100%", boxSizing: "border-box", font: "inherit" };
  return (
    <>
      <SheetHead title="新建资源包" sub="按主题归类素材；一个资源包可被多个视频关联" onClose={m.closeSheet} />
      <div style={{ flex: "none", padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={label}>名称</span>
          <input className="m-field" aria-label="资源包名称" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：角色 · 老陈" style={{ ...field, minHeight: 46, padding: "0 12px", fontSize: 16 }} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={label}>描述 · 可选</span>
          <textarea className="m-field" aria-label="资源包描述" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="这个资源包放什么素材" style={{ ...field, minHeight: 64, padding: "10px 12px", fontSize: 15, lineHeight: 1.5, resize: "vertical" }} />
        </div>
      </div>
      <SheetFoot line={issue ?? "创建后可直接上传或用 AI 生成素材"}>
        <button className="btn btn-primary" onClick={() => void creating.once(create)} disabled={!!issue || creating.busy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16 }}>创建资源包</button>
      </SheetFoot>
    </>
  );
}

/**
 * 资源包操作 (design pmore): 选择多个, AI 生成图片, 删除资源包 (two taps; its resources go too, its videos are unlinked
 * and its generating images stop; 撤销 for 4.5 s).
 */
export function PackMoreSheet({ packId }: { packId: string }) {
  const m = useM();
  const { state } = m;
  const pack = state.packs.find((p) => p.id === packId);
  if (!pack) return null;
  const res = state.resources.filter((r) => r.packId === packId);
  const videos = state.videos.filter((v) => v.packIds.includes(packId)).length;
  const generating = res.filter((r) => r.status === "generating").length;
  const del = () => m.armOr("delpack", () => {
    m.deferDelete({ id: packId, url: `/api/packs/${packId}`, text: `已删除资源包「${pack.name}」${videos ? ` · ${videos} 个视频已解除关联` : ""}${generating ? ` · ${generating} 张生成中的图片已终止` : ""}` });
    m.go("/mobile/packs");
  });
  return (
    <ActionList title={pack.name} sub={`${res.length} 个资源${videos ? ` · 关联 ${videos} 个视频` : ""}`} items={[
      { label: "选择多个", icon: "check", on: () => { m.closeSheet(); m.setPackSelect(packId); } },
      { label: "AI 生成图片", icon: "image", on: () => m.openSheet({ k: "ai", packId }) },
      { label: m.arm === "delpack" ? `删除「${pack.name}」及 ${res.length} 个资源${generating ? ` · ${generating} 张生成中的图片会终止` : ""} · 再点一次确认` : "删除资源包", icon: "trash", danger: true, on: del },
    ]} />
  );
}

/**
 * 素材预览 (design pv, closure 07): view or play it, rename, the image's description (AI 生成) or the 音色's (required;
 * changing it makes the rewrites that use it stale), where it is used, and 删除 (two taps, 撤销 for 4.5 s).
 */
export function PreviewSheet({ resId, back }: { resId: string; back?: Sheet }) {
  const m = useM();
  const { state } = m;
  const r = state.resources.find((x) => x.id === resId);
  const name = useDraft(r?.name ?? "", (v) => m.run(api.patch(`/api/resources/${resId}`, { name: v.trim() || r?.name || "未命名" })), null);
  const desc = useDraft(r?.description ?? "", (v) => m.run(api.patch(`/api/resources/${resId}`, { description: v.trim() })));
  const [describing, setDescribing] = useState(false);
  if (!r || m.hidden.has(r.id)) return null;
  const t = TYPE_VIS[r.type];
  const isA = r.type === "audio" || r.type === "voice";
  const src = fileUrl(r.file);
  const pack = state.packs.find((p) => p.id === r.packId);
  const uses = resourceUses(r.id, state.videos, state.segments, state.resources);
  const playing = m.player.playingId === r.id;
  const bars = resampleBars(r.meta.peaks?.length ? r.meta.peaks : pseudoBars(r.id, 36), 36);
  const size = r.meta.size ?? (r.width && r.height ? `${r.width}×${r.height}` : null);
  const kv: [string, string][] = [
    ["来源", SOURCE_LABEL[r.source]], [r.durationSec ? "时长" : "尺寸", r.durationSec ? clock(r.durationSec) : size ?? "—"], ["资源包", pack?.name ?? "—"],
    ...(r.meta.workflow ? [["工作流", r.meta.workflow] as [string, string]] : []), ...(r.meta.lang ? [["语言", r.meta.lang] as [string, string]] : []),
  ];
  const aiDesc = async () => {
    await desc.settled();
    setDescribing(true);
    await m.run(api.post(`/api/resources/${r.id}/describe`, { hint: "" }), "描述已生成，可继续修改");
    setDescribing(false);
  };
  const del = () => m.armOr(`delres:${r.id}`, () => {
    m.closeSheet();
    m.deferDelete({ id: r.id, url: `/api/resources/${r.id}`, text: `已删除「${baseName(r.name)}」${uses.length ? ` · ${uses.length} 个片段需重选` : ""}` });
  });
  const armed = m.arm === `delres:${r.id}`;
  const field: React.CSSProperties = { width: "100%", minHeight: 76, padding: "10px 12px", lineHeight: 1.5, resize: "none" };
  return (
    <>
      <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 8, padding: "4px 8px 8px 16px" }}>
        {back && <button onClick={() => m.openSheet(back)} className="m-link" style={{ flex: "none", height: 36, marginLeft: -10, padding: "0 6px 0 2px", display: "flex", alignItems: "center", fontSize: 14, fontWeight: 700 }}><MIcon name="back" size={20} />选择音色</button>}
        <span style={{ flex: "none", fontSize: 11, fontWeight: 800, padding: "2px 7px", borderRadius: 5, background: "var(--color-accent-100)", color: "var(--color-accent-800)" }}>{t.label}</span>
        <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
        <button onClick={m.closeSheet} aria-label="关闭" style={{ flex: "none", width: 44, height: 44, border: 0, background: "none", color: "var(--color-neutral-700)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="x" size={22} /></button>
      </div>
      <div className="m-scroll" style={{ padding: "0 16px 10px", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ position: "relative", aspectRatio: "16/9", borderRadius: 12, background: isA ? "var(--color-neutral-200)" : "#000", color: t.fg, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {r.type === "image" && src && <img src={src} alt={r.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />}
          {r.type === "video" && src && <video src={src} controls playsInline preload="metadata" style={{ width: "100%", height: "100%", objectFit: "contain" }} />}
          {isA && (
            <div style={{ display: "flex", alignItems: "center", gap: 12, width: "86%" }}>
              <button onClick={() => m.player.toggle(r.id, src)} aria-label="试听" style={{ flex: "none", width: 48, height: 48, borderRadius: "50%", border: 0, background: "var(--color-surface)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "var(--shadow-sm)", cursor: "pointer" }}><MIcon name={playing ? "pause" : "play"} size={20} /></button>
              <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 2, height: 64, overflow: "hidden" }}>
                {bars.map((h, i) => <span key={i} style={{ flex: 1, borderRadius: 1, height: `${Math.round(22 + h * 70)}%`, background: playing && i / bars.length <= m.player.progress ? "var(--color-accent)" : "var(--color-neutral-500)" }} />)}
              </div>
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={label}>名称</span>
          <input className="m-field" aria-label="素材名称" value={name.value} onChange={(e) => name.set(e.target.value)} onFocus={name.onFocus} onBlur={name.onBlur} style={{ minHeight: 44, padding: "0 12px" }} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: "10px 14px" }}>
          {kv.map(([k, v]) => <div key={k} style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{k}</span><span style={{ fontSize: 14, wordBreak: "break-word" }}>{v}</span></div>)}
        </div>
        {r.type === "image" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ ...label, flex: 1 }}>图片描述 · 作为引用主体时保持外观一致</span>
              <button onClick={() => void aiDesc()} disabled={describing} style={{ flex: "none", height: 32, padding: "0 10px", borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)", font: "inherit", fontSize: 12, fontWeight: 700, color: "var(--color-accent-700)", display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}><MIcon name="sparkle" size={14} />AI 生成</button>
            </div>
            <div style={{ position: "relative" }}>
              <textarea className="m-field" aria-label="图片描述" value={desc.value} onChange={(e) => desc.set(e.target.value)} onFocus={desc.onFocus} onBlur={desc.onBlur} placeholder="身份保留要点：轮廓、比例、配色、标志特征…" style={field} />
              {describing && <div style={{ position: "absolute", inset: 0, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 82%,transparent)", fontSize: 13, fontWeight: 600, color: "var(--color-accent-700)" }}><Spin size={16} />识图中…</div>}
            </div>
          </div>
        )}
        {r.type === "voice" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={label}>音色描述 · 写进 H3 提示词</span>
            <textarea className="m-field" aria-label="音色描述" value={desc.value} onChange={(e) => desc.set(e.target.value)} onFocus={desc.onFocus} onBlur={desc.onBlur} placeholder="写清性别、年龄、音高、质感和说话习惯"
              style={{ ...field, minHeight: 84, ...(desc.value.trim() ? {} : { borderColor: DANGER }) }} />
            {!desc.value.trim() && <span style={{ display: "flex", gap: 4, fontSize: 12, lineHeight: 1.5, color: DANGER }}><span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="warn" size={13} /></span>描述为空。只靠参考音频时贴近度会下降。</span>}
            {uses.length > 0 && <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>改动会让 {uses.length} 个使用它的片段的改写稿标记为过期。</span>}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={label}>{r.type === "voice" ? "使用这个音色的片段" : "被引用于"}</span>
          {uses.map((u) => (
            <button key={`${u.segId}:${u.how}`} onClick={() => m.go(targetHref({ k: "seg", videoId: u.videoId, segId: u.segId }))} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 48, padding: "0 12px", borderRadius: 10, border: 0, background: "var(--color-surface)", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
              <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}><span style={{ fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{u.title}</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{u.how}</span></span>
              <span style={{ color: "var(--color-neutral-500)" }}><MIcon name="fwd" size={18} /></span>
            </button>
          ))}
          {!uses.length && <span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>尚未被任何片段引用</span>}
        </div>
        <button onClick={del} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 46, borderRadius: 10, border: `1px solid color-mix(in srgb,${DANGER} 40%,transparent)`, background: "none", font: "inherit", fontSize: 14, fontWeight: 700, color: DANGER, cursor: "pointer" }}>
          <MIcon name="trash" size={16} />{armed ? (uses.length ? `被 ${uses.length} 个片段使用 · 再点一次删除` : "再点一次确认删除") : "删除素材"}
        </button>
      </div>
    </>
  );
}
