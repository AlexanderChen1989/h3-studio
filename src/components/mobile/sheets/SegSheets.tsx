"use client";
import type { MemoryRisk } from "@/lib/comfy/memory";
import type { Segment } from "@/lib/types";
import { api } from "../../api";
import { segIndex } from "../../vm";
import { useGenerate } from "../generate";
import { MIcon } from "../MIcon";
import { segStale, staleText, videoSegs } from "../mvm";
import { useM } from "../shell";
import { ActionList } from "./VideoSheets";

/** 片段操作 (design mo): 上移 / 下移 / 复制片段 / 删除片段 (two taps; 撤销 for 4.5 s). */
export function SegMoreSheet({ segId }: { segId: string }) {
  const m = useM();
  const seg = m.state.segments.find((s) => s.id === segId);
  if (!seg) return null;
  const siblings = videoSegs(m.state.segments, seg.videoId);
  const i = siblings.findIndex((s) => s.id === segId);
  const generating = m.state.jobs.some((j) => j.kind === "segment" && j.targetId === segId);
  const move = async (by: -1 | 1) => {
    m.closeSheet();
    await m.run(api.post(`/api/segments/${segId}/move`, { by }), `已移到第 ${i + by + 1} 位`);
  };
  const duplicate = async () => {
    const out = await m.run(api.post<{ segment: Segment }>(`/api/segments/${segId}/duplicate`));
    if (!out) return;
    m.go(`/mobile/v/${seg.videoId}/s/${out.segment.id}`);
    m.toast(`已复制为 ${segIndex(i + 1)} · 素材、音色、提示词与参数已带上`);
  };
  const del = () => m.armOr("delseg", () => {
    m.deferDelete({ id: segId, url: `/api/segments/${segId}`, text: `已删除「${seg.name}」${generating ? " · 生成将终止" : ""}` });
    m.go(`/mobile/v/${seg.videoId}`);
  });
  return (
    <ActionList title={`${segIndex(i)} ${seg.name}`} sub="复制会带上素材、图片音色、提示词与参数" items={[
      { label: "上移", icon: "up", disabled: i === 0, on: () => void move(-1) },
      { label: "下移", icon: "down", disabled: i === siblings.length - 1, on: () => void move(1) },
      { label: "复制片段", icon: "copy", on: () => void duplicate() },
      { label: m.arm === "delseg" ? (generating ? "生成中 · 再点一次终止并删除" : "再点一次确认删除") : "删除片段", icon: "trash", danger: true, on: del },
    ]} />
  );
}

/** 改写稿已过期 (closure 02, design sg): rewrite then generate, generate once with the 原文, or keep the old rewrite. */
export function StaleSheet({ segId }: { segId: string }) {
  const m = useM();
  const gen = useGenerate();
  const seg = m.state.segments.find((s) => s.id === segId);
  if (!seg) return null;
  const reason = staleText(segStale(seg, m.state)) || "改写稿与当前设置不一致";
  const then = (fn: () => Promise<unknown>) => {
    m.closeSheet();
    void fn();
  };
  return (
    <>
      <div style={{ flex: "none", padding: "4px 16px 8px", display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ fontWeight: 800, fontSize: 19 }}>改写稿已过期</span>
        <span style={{ fontSize: 14, lineHeight: 1.55, color: "var(--color-neutral-700)" }}>{reason}。直接生成会用旧的改写稿，最新的修改不会生效。</span>
      </div>
      <div style={{ flex: "none", padding: "8px 16px 6px", display: "flex", flexDirection: "column", gap: 8 }}>
        <button className="btn btn-primary" onClick={() => then(async () => { if (await gen.rewrite(segId)) await gen.checked(segId); })} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}><MIcon name="sparkle" size={17} />重新改写后生成</button>
        <button className="btn btn-secondary" onClick={() => then(() => gen.checked(segId, true))} style={{ minHeight: 48, justifyContent: "center", fontSize: 15 }}>改用原文生成</button>
        <button onClick={() => then(async () => { if (await m.run(api.patch(`/api/segments/${segId}`, { rewriteCurrent: true }))) await gen.checked(segId); })}
          style={{ minHeight: 44, border: 0, background: "none", font: "inherit", fontSize: 14, color: "var(--color-neutral-700)", cursor: "pointer" }}>仍用旧改写稿生成</button>
      </div>
    </>
  );
}

const gb = (b: number) => Math.round(b / 2 ** 30);
/** 内存可能不够 (as the desktop's MemoryRiskDialog): go anyway or not. */
export function MemorySheet({ segId, risk, orig }: { segId: string; risk: MemoryRisk; orig: boolean }) {
  const m = useM();
  const gen = useGenerate();
  return (
    <>
      <div style={{ flex: "none", padding: "4px 16px 8px", display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ fontWeight: 800, fontSize: 19 }}>内存可能不够</span>
        <span style={{ fontSize: 14, lineHeight: 1.55, color: "var(--color-neutral-700)" }}>
          最近 {risk.jobs} 个规模相近的片段运行时，整机内存用到约 {gb(risk.peakUsed)} / {gb(risk.total)} GB。继续生成可能因内存不足失败（ComfyUI 会自动重启）。缩短时长可以减少内存占用。
        </span>
      </div>
      <div style={{ flex: "none", padding: "8px 16px 6px", display: "flex", flexDirection: "column", gap: 8 }}>
        <button className="btn btn-primary" onClick={() => { m.closeSheet(); void gen.submit(segId, orig); }} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}><MIcon name="sparkle" size={17} />仍要生成</button>
        <button className="btn btn-secondary" onClick={m.closeSheet} style={{ minHeight: 48, justifyContent: "center", fontSize: 15 }}>取消</button>
      </div>
    </>
  );
}
