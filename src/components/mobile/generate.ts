"use client";
import type { MemoryRisk } from "@/lib/comfy/memory";
import { featureOn, resFloorIssue } from "@/lib/recipes";
import type { Segment } from "@/lib/types";
import { api } from "../api";
import { continuesTake } from "../videos/pick";
import { segSubjects } from "../vm";
import { regenSummary, rwModelName, segBlocker, segStale, videoSegs, type RegenOutcome } from "./mvm";
import { useM } from "./shell";

/**
 * 生成 on the phone, in the desktop's order: an outdated 改写稿 asks first (closure 02), then the memory check, then
 * the queue. A 409 for an outdated rewrite (the 原文 saved just before 生成) opens the same question.
 */
/** 生成 under way on this page, per segment: a second tap (or 重试 in 任务) is dropped instead of queuing twice. */
const inflight = new Set<string>();
async function alone<T>(key: string, fn: () => Promise<T>, busy: T): Promise<T> {
  if (inflight.has(key)) return busy;
  inflight.add(key);
  try {
    return await fn();
  } finally {
    inflight.delete(key);
  }
}

export function useGenerate() {
  const m = useM();
  const submit = (segId: string, orig = false): Promise<boolean> => alone(`submit:${segId}`, async () => {
    try {
      const { job } = await api.post<{ job: { id: string } }>(`/api/segments/${segId}/generate`, orig ? { prompt: "orig" } : {});
      const s = (await m.refresh()) ?? m.latest();
      const seg = s.segments.find((x) => x.id === segId);
      // Where it stands (design generateSeg): running now, or its place in ComfyUI's queue once the tracker knows it.
      const pos = s.jobs.find((j) => j.id === job?.id)?.queuePos;
      const hold = seg ? ` · 预占 ${seg.durationSec} 秒` : "";
      m.toast(pos === 0 ? `开始生成${hold}` : `已加入 ComfyUI 队列${pos ? ` · 第 ${pos} 位` : ""}${hold}`);
      return true;
    } catch (e) {
      const msg = (e as Error).message;
      await m.refresh();
      if (msg.includes("改写稿已过期")) m.openSheet({ k: "stale", segId });
      else m.toast(msg);
      return false;
    }
  }, false);
  // 内存风险: comparable segments took the machine near its RAM limit — the user decides (no answer: just go).
  const checked = async (segId: string, orig = false): Promise<boolean> => {
    const { risk } = await api.get<{ risk: MemoryRisk | null }>(`/api/segments/${segId}/memory-risk`).catch(() => ({ risk: null }));
    if (!risk) return submit(segId, orig);
    m.openSheet({ k: "memory", segId, risk, orig });
    return false;
  };
  const generate = (segId: string): Promise<void> => alone(`gen:${segId}`, async () => {
    const s = (await m.refresh()) ?? m.latest();
    const seg = s.segments.find((x) => x.id === segId);
    if (!seg) return;
    if (featureOn(s.config, "rewrite") && seg.rewrite?.use === "rw" && segStale(seg, s).length) return m.openSheet({ k: "stale", segId });
    await checked(segId);
  }, undefined);
  const rewrite = async (segId: string): Promise<Segment | null> => {
    const model = rwModelName(m.rwModel, m.latest().config);
    if (!model) {
      m.toast("还没有可用的改写模型，请联系管理员");
      return null;
    }
    m.setRwBusy(segId);
    const out = await m.run(api.post<{ segment: Segment }>(`/api/segments/${segId}/rewrite`, { model }));
    m.setRwBusy(null);
    return out?.segment ?? null;
  };
  /**
   * 按当前设置重新生成 (closure 02): the total first — more than is left stops it all; then each one is queued as is
   * (no questions per segment) unless the phone's own checks stop it. The toast says what was queued, what needs
   * fixing, what waits for the previous segment (Motion) and what the server refused.
   */
  const regen = async (ids: string[]): Promise<void> => {
    const s = m.latest();
    const segs = ids.map((id) => s.segments.find((x) => x.id === id)).filter((x): x is Segment => !!x);
    const need = segs.reduce((a, x) => a + x.durationSec, 0);
    if (need > m.quota.remaining) return m.toast(`额度不足：需要 ${need} 秒，本月剩余 ${m.quota.remaining} 秒`);
    const rewriteOn = featureOn(s.config, "rewrite");
    const outcomes: RegenOutcome[] = [];
    for (const x of segs) {
      const video = s.videos.find((v) => v.id === x.videoId);
      const siblings = videoSegs(s.segments, x.videoId);
      const i = siblings.findIndex((y) => y.id === x.id);
      const blocker = video && segBlocker(x, { resources: s.resources, subjects: segSubjects(x, s.subjects).length, opensOnPrev: continuesTake(x, i, siblings[i - 1]), rewriteOn, resIssue: resFloorIssue(s.config, x.mode, x.model, video.res) });
      if (blocker) { outcomes.push("blocked"); continue; }
      outcomes.push(await alone(`submit:${x.id}`, () => api.post(`/api/segments/${x.id}/generate`, {}).then((): RegenOutcome => "ok", (e: Error): RegenOutcome =>
        e.message.includes("前一片段还在生成") ? "motion" : e.message.includes("改写稿已过期") ? "blocked" : { error: e.message }), "ok"));
    }
    await m.refresh();
    m.toast(regenSummary(outcomes));
  };
  return { generate, checked, submit, rewrite, regen };
}
