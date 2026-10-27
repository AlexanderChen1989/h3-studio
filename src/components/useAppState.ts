"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyOverlay, haveParam, mergeState, nextTags, type Overlay, type StateReply, type StateTags } from "@/lib/state-sync";
import type { AppState, Segment } from "@/lib/types";
import { authRedirect } from "./api";

/**
 * Polls /api/state: 1 s while jobs or exports are active, otherwise 5 s. Each poll sends back the content tags it
 * holds, so only what changed comes over the wire (state-sync). `optimistic` shows a segment change at once; the
 * returned function drops it once the save and the refresh after it are done.
 */
export function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef<{ state: AppState | null; tags: StateTags }>({ state: null, tags: {} });
  const overlayId = useRef(0);
  const load = useCallback(async (): Promise<AppState | null> => {
    try {
      const res = await fetch(`/api/state?${haveParam(held.current.state ? held.current.tags : {})}`, { cache: "no-store" });
      if (!res.ok) {
        if (authRedirect(res.status, await res.json().catch(() => null))) return null;
        throw new Error(`状态加载失败（${res.status}）`);
      }
      const reply = (await res.json()) as StateReply;
      const s = mergeState(held.current.state, reply);
      held.current = { state: s, tags: nextTags(held.current.tags, reply) };
      setState(s);
      setError(null);
      return s;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, []);
  useEffect(() => {
    let alive = true;
    const loop = async () => {
      const s = await load();
      if (!alive) return;
      const busy = !!s && (s.jobs.length > 0 || s.exports.some((e) => e.status === "running"));
      timer.current = setTimeout(loop, busy ? 1000 : 5000);
    };
    void loop();
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);
  const refresh = useCallback(async () => {
    await load();
  }, [load]);
  const optimistic = useCallback((segId: string, patch: Partial<Segment>) => {
    const id = ++overlayId.current;
    setOverlays((o) => [...o, { id, segId, patch }]);
    return () => setOverlays((o) => o.filter((x) => x.id !== id));
  }, []);
  const shown = useMemo(() => applyOverlay(state, overlays), [state, overlays]);
  return { state: shown, error, refresh, load, optimistic };
}
