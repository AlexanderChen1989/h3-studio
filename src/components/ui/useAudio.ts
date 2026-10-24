"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";

/**
 * One player for the whole page: toggling any id stops whatever else is playing (预览 TTS 语音 puts players in the
 * references, the 对白 strip and the 对白 panel at once). A component that unmounts stops what it started.
 */
type Snap = { playingId: string | null; progress: number };
const IDLE: Snap = { playingId: null, progress: 0 };
let snap: Snap = IDLE;
let el: HTMLAudioElement | null = null;
let owner: object | null = null;
const subs = new Set<() => void>();
const set = (s: Snap) => { snap = s; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => void subs.delete(f); };
function stop() {
  el?.pause();
  el = null;
  owner = null;
  set(IDLE);
}

export function useAudio() {
  const me = useRef({}).current;
  const { playingId, progress } = useSyncExternalStore(subscribe, () => snap, () => IDLE);
  useEffect(() => () => { if (owner === me) stop(); }, [me]);
  const toggle = (id: string, url: string | null) => {
    if (snap.playingId === id) return stop();
    el?.pause();
    if (!url) return stop();
    const a = new Audio(url);
    el = a;
    owner = me;
    a.ontimeupdate = () => { if (el === a) set({ playingId: id, progress: a.duration ? a.currentTime / a.duration : 0 }); };
    a.onended = () => { if (el === a) stop(); };
    set({ playingId: id, progress: 0 });
    void a.play().catch(() => { if (el === a) stop(); });
  };
  return { playingId, progress, toggle, stop };
}
