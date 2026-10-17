"use client";
import { useEffect, useRef, useState } from "react";
import type { Resource, Segment } from "@/lib/types";
import { api } from "../api";
import { useWb } from "../ctx";
import { readPref, writePref } from "../prefs";
import { EditableText } from "../ui/EditableText";
import { Icon } from "../ui/Icon";
import { PrimaryButton } from "../ui/PrimaryButton";
import { Seg } from "../ui/Seg";
import { DEFAULT_LAYOUT, editorLayout, LAYOUT_KEYS, segSubjects, layoutMeta, nameWidth, outputLabel, videoSummary, type LayoutKey } from "../vm";
import { continuesTake, pickPatch } from "./pick";
import { ResourcePanel } from "./ResourcePanel";
import { SegmentEditor } from "./SegmentEditor";
import { SegmentTimeline } from "./SegmentTimeline";

export function VideoEditor({ id, segId }: { id: string; segId?: string }) {
  const { state, go, open, run, toast, setPickResource } = useWb();
  const [layout, setLayout] = useState<LayoutKey>(() => readPref<LayoutKey>("layout", DEFAULT_LAYOUT));
  const [resCollapsed, setResCollapsed] = useState(() => readPref("resCollapsed", false));
  const [tlCollapsed, setTlCollapsed] = useState(() => readPref("tlCollapsed", false));
  const [slot, setSlot] = useState<"first" | "last" | null>(null);
  const video = state.videos.find((v) => v.id === id);
  const segs = state.segments.filter((s) => s.videoId === id).sort((a, b) => a.position - b.position);
  const cur = segs.find((s) => s.id === segId) ?? segs[0];
  const curIndex = cur ? segs.indexOf(cur) : -1;

  const pick = (r: Resource) => {
    if (!cur) return;
    const out = pickPatch(cur, r, slot, (rid) => state.resources.find((x) => x.id === rid), segSubjects(cur, state.subjects).map((j) => j.resId), continuesTake(cur, curIndex, segs[curIndex - 1]));
    if (out.preview) return open({ kind: "preview", resId: r.id });
    if (out.patch) void run(api.patch(`/api/segments/${cur.id}`, out.patch));
    if (out.toast) toast(out.toast);
    setSlot(null);
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    setPickResource((rid: string) => {
      const r = state.resources.find((x) => x.id === rid);
      if (r) pickRef.current(r);
    });
    return () => setPickResource(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setPickResource, state.resources]);

  if (!video) return <div style={{ padding: 32, color: "var(--color-neutral-600)" }}>视频不存在。<button className="btn btn-ghost" onClick={() => go({ v: "videos" })}>返回视频列表</button></div>;

  const L = editorLayout(layout, resCollapsed, tlCollapsed);
  const select = (sid: string) => { setSlot(null); go({ v: "video", id, seg: sid }); };
  const addSeg = async () => {
    const out = await run(api.post<{ segment: Segment }>(`/api/videos/${id}/segments`));
    if (out) select(out.segment.id);
  };
  const removeVideo = async () => {
    if (!confirm(`删除视频「${video.name}」及其全部 ${segs.length} 个片段？`)) return;
    if (await run(api.del(`/api/videos/${id}`), "已删除视频")) go({ v: "videos" });
  };
  const packNames = video.packIds.map((p) => state.packs.find((x) => x.id === p)?.name).filter(Boolean).join("、") || "未关联";
  const dims = outputLabel(video);
  const toggleRes = () => { setResCollapsed(!resCollapsed); writePref("resCollapsed", !resCollapsed); };
  const toggleTl = () => { setTlCollapsed(!tlCollapsed); writePref("tlCollapsed", !tlCollapsed); };
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-2) var(--space-4)", borderBottom: "1px solid var(--color-divider)", flex: "none", minWidth: 0 }}>
        <button className="btn btn-ghost btn-icon" onClick={() => go({ v: "videos" })} style={{ flex: "none" }}><Icon name="back" /></button>
        <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.15, flex: "1 1 auto", minWidth: 120, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginLeft: -8 }}>
            <EditableText key={video.id} value={video.name} onCommit={(name) => api.patch(`/api/videos/${id}`, { name }).then(() => run(Promise.resolve()))} emptyFallback="未命名视频" placeholder="视频名称" title="点击修改名称" autoFocus={video.name === "未命名视频"} className="hov-border focus-edit"
              style={{ width: `${nameWidth(video.name)}ch`, minWidth: "6ch", maxWidth: 320, font: "inherit", fontFamily: "var(--font-heading)", fontWeight: 700, fontSize: 20, lineHeight: 1.2, color: "var(--color-text)", background: "transparent", border: "1px solid transparent", borderRadius: 6, padding: "1px 8px" }} />
            <span style={{ color: "var(--color-neutral-500)" }}><Icon name="edit" size={13} /></span>
          </div>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{videoSummary(segs)}</span>
        </div>
        <button className="btn btn-secondary" onClick={() => open({ kind: "link", videoId: id })} title={`关联资源包：${packNames}（点击管理）`} style={{ flex: "0 1 auto", minWidth: 0, maxWidth: 280, gap: 6, fontWeight: 500, fontSize: 13, padding: "6px 10px" }}>
          <Icon name="pkg" size={14} /><span style={{ flex: "none" }}>资源包 {video.packIds.length}</span>
          <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12, color: "var(--color-neutral-600)" }}>{packNames}</span>
        </button>
        <button className="btn btn-secondary" onClick={() => open({ kind: "subj", videoId: id })} title="全局主体：跨片段复用的角色 / 道具参考（点击管理）" style={{ flex: "none", whiteSpace: "nowrap", gap: 6, fontWeight: 500, fontSize: 13, padding: "6px 10px" }}>
          <Icon name="user" size={14} /><span>主体 {state.subjects.filter((j) => j.videoId === id).length}</span>
        </button>
        <button className="btn btn-secondary" onClick={() => open({ kind: "output", videoId: id })} title={`视频输出 ${video.ratio} · ${video.res} · ${dims}（点击修改）`} style={{ flex: "none", whiteSpace: "nowrap", gap: 6, fontWeight: 500, fontSize: 13, padding: "6px 10px" }}>
          <span>{video.ratio}</span><span style={{ color: "var(--color-neutral-400)" }}>·</span><span>{video.res}</span>
          {video.refine.on && <span className="tag tag-accent" style={{ fontSize: 10, padding: "0 5px" }}>REFINE</span>}
          <Icon name="edit" size={13} />
        </button>
        <Seg<LayoutKey> small title="编辑器布局" value={layout} onChange={(k) => { setLayout(k); writePref("layout", k); }} style={{ flex: "none" }}
          options={LAYOUT_KEYS.map((k) => ({ value: k, label: layoutMeta(k).label, title: layoutMeta(k).title }))} />
        <button className="btn btn-secondary" onClick={() => open({ kind: "post", videoId: id })} title="后处理：对已完成片段做 SeedVR2 超分放大，结果作为片段新版本" style={{ flex: "none", whiteSpace: "nowrap", gap: 6, fontWeight: 500, fontSize: 13, padding: "6px 10px" }}>
          <Icon name="sparkle" size={13} /><span>后处理</span>
        </button>
        <PrimaryButton onClick={() => open({ kind: "export", videoId: id })} style={{ flex: "none", whiteSpace: "nowrap" }}><Icon name="download" />导出拼接</PrimaryButton>
        <button className="btn btn-ghost btn-icon" onClick={removeVideo} title="删除视频" style={{ flex: "none", color: "var(--color-neutral-700)" }}><Icon name="trash" /></button>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateAreas: L.areas, gridTemplateColumns: L.cols, gridTemplateRows: L.rows }}>
        <SegmentTimeline L={L} segs={segs} curId={cur?.id} jobs={state.jobs} collapsed={tlCollapsed} toggle={toggleTl} onSelect={select} onAdd={addSeg} />
        <ResourcePanel L={L} video={video} cur={cur} collapsed={resCollapsed} toggle={toggleRes} onPick={pick} />
        <section style={{ gridArea: "edit", minWidth: 0, minHeight: 0, overflow: "auto", padding: "var(--space-6)" }}>
          {cur ? (
            <SegmentEditor key={cur.id} video={video} seg={cur} index={curIndex} slot={slot} setSlot={setSlot}
              onDeleted={() => { const next = segs[curIndex + 1] ?? segs[curIndex - 1]; go(next ? { v: "video", id, seg: next.id } : { v: "video", id }); }} />
          ) : (
            <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "var(--space-3)", color: "var(--color-neutral-600)" }}>
              <Icon name="film" /><span>还没有片段</span>
              <button className="btn btn-secondary" onClick={addSeg}><Icon name="plus" size={14} />新建片段</button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
