"use client";
import type { MemoryRisk } from "@/lib/comfy/memory";
import { featureOn } from "@/lib/recipes";
import type { Segment } from "@/lib/types";
import { api } from "../api";
import { segStale } from "./mvm";
import { useM } from "./shell";

/**
 * 生成 on the phone, in the desktop's order: an outdated 改写稿 asks first (closure 02), then the memory check, then
 * the queue. A 409 for an outdated rewrite (the 原文 saved just before 生成) opens the same question.
 */
export function useGenerate() {
  const m = useM();
  const submit = async (segId: string, orig = false): Promise<boolean> => {
    try {
      await api.post(`/api/segments/${segId}/generate`, orig ? { prompt: "orig" } : {});
      const seg = ((await m.refresh()) ?? m.latest()).segments.find((x) => x.id === segId);
      m.toast(`已加入 ComfyUI 队列${seg ? ` · 预占 ${seg.durationSec} 秒` : ""}`);
      return true;
    } catch (e) {
      const msg = (e as Error).message;
      await m.refresh();
      if (msg.includes("改写稿已过期")) m.openSheet({ k: "stale", segId });
      else m.toast(msg);
      return false;
    }
  };
  // 内存风险: comparable segments took the machine near its RAM limit — the user decides (no answer: just go).
  const checked = async (segId: string, orig = false): Promise<boolean> => {
    const { risk } = await api.get<{ risk: MemoryRisk | null }>(`/api/segments/${segId}/memory-risk`).catch(() => ({ risk: null }));
    if (!risk) return submit(segId, orig);
    m.openSheet({ k: "memory", segId, risk, orig });
    return false;
  };
  const generate = async (segId: string): Promise<void> => {
    const s = (await m.refresh()) ?? m.latest();
    const seg = s.segments.find((x) => x.id === segId);
    if (!seg) return;
    if (featureOn(s.config, "rewrite") && seg.rewrite?.use === "rw" && segStale(seg, s).length) return m.openSheet({ k: "stale", segId });
    await checked(segId);
  };
  const rewrite = async (segId: string): Promise<Segment | null> => {
    const c = m.latest().config;
    const model = c.rwModel || c.models[0]?.name;
    if (!model) {
      m.toast("还没有可用的改写模型，请联系管理员");
      return null;
    }
    m.setRwBusy(segId);
    const out = await m.run(api.post<{ segment: Segment }>(`/api/segments/${segId}/rewrite`, { model }));
    m.setRwBusy(null);
    return out?.segment ?? null;
  };
  return { generate, checked, submit, rewrite };
}
