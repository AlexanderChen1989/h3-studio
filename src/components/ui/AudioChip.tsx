"use client";
import { clock } from "@/lib/dims";
import type { Resource } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { useWb } from "../ctx";
import { pseudoBars, resampleBars } from "../vm";
import { AudioBars } from "./AudioBars";
import { Icon, Spinner } from "./Icon";
import { useAudio } from "./useAudio";

/**
 * 预览 TTS 语音 (design 2026-10-24): an audio resource's play / pause, its waveform and length, or a spinner and
 * 合成中 n% while it is being made. `stacked`: the button above the waveform, for a reference tile.
 */
export function AudioChip({ res, bars = 24, height = 18, stacked }: { res: Resource; bars?: number; height?: number; stacked?: boolean }) {
  const { state } = useWb();
  const audio = useAudio();
  const gen = res.status === "generating";
  const playing = audio.playingId === res.id;
  const peaks = resampleBars(res.meta.peaks?.length ? res.meta.peaks : pseudoBars(res.id, bars), bars);
  const progress = gen ? state.jobs.find((j) => j.targetId === res.id)?.progress ?? 0 : 0;
  const button = (
    <button className="btn btn-secondary btn-icon" disabled={gen || !res.file} title="试听"
      onClick={(e) => { e.stopPropagation(); audio.toggle(res.id, fileUrl(res.file)); }}
      style={{ width: stacked ? 30 : 28, height: stacked ? 30 : 28, flex: "none", borderRadius: stacked ? "50%" : undefined }}>
      {gen ? <Spinner size={14} /> : <Icon name={playing ? "pause" : "play"} size={14} />}
    </button>
  );
  const wave = <AudioBars peaks={peaks} progress={playing ? audio.progress : 0} height={height} barWidth={2} gap={2} />;
  const meta = gen ? `合成中 ${Math.round(progress)}%` : res.durationSec ? clock(res.durationSec) : "";
  if (stacked) {
    return (
      <>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5, width: "100%", padding: "0 8px", overflow: "hidden" }}>
          {button}
          <div style={{ display: "flex", justifyContent: "center", width: "100%", overflow: "hidden" }}>{wave}</div>
        </div>
        {meta && <span style={{ position: "absolute", right: 4, bottom: 3, fontSize: 10 }}>{meta}</span>}
      </>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
      {button}
      <div style={{ flex: 1, minWidth: 40, overflow: "hidden" }}>{wave}</div>
      <span style={{ flex: "none", fontSize: 11, color: "var(--color-neutral-600)" }}>{meta}</span>
    </div>
  );
}
