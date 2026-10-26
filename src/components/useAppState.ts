"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppState } from "@/lib/types";
import { authRedirect } from "./api";

/** Polls /api/state: 1 s while jobs or exports are active, otherwise 5 s. */
export function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const load = useCallback(async (): Promise<AppState | null> => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) {
        if (authRedirect(res.status, await res.json().catch(() => null))) return null;
        throw new Error(`状态加载失败（${res.status}）`);
      }
      const s = (await res.json()) as AppState;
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
  return { state, error, refresh, load };
}
