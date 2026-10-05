"use client";
import { useEffect, useRef, useState } from "react";

/** One shared player: toggling another id stops the current one. */
export function useAudio() {
  const el = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => () => { el.current?.pause(); }, []);
  const stop = () => {
    el.current?.pause();
    setPlayingId(null);
    setProgress(0);
  };
  const toggle = (id: string, url: string | null) => {
    if (playingId === id) return stop();
    el.current?.pause();
    if (!url) return;
    const a = new Audio(url);
    el.current = a;
    a.ontimeupdate = () => setProgress(a.duration ? a.currentTime / a.duration : 0);
    a.onended = () => { setPlayingId(null); setProgress(0); };
    setPlayingId(id);
    setProgress(0);
    void a.play().catch(() => setPlayingId(null));
  };
  return { playingId, progress, toggle, stop };
}
