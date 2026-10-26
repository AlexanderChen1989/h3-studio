import type { Segment } from "./types";

type SigInputs = Pick<Segment, "mode" | "refs" | "refVoice" | "firstRes" | "lastRes" | "durationSec" | "model" | "faceFix" | "sharpen" | "motion">;

/**
 * 已修改 (员工移动端 design GSIG, round 3): what a take was generated from, so a later edit shows. `prompt` is the
 * text actually generated from — the AI 改写 text when that was used (the server's effective prompt, the client's
 * effectivePrompt). Only the inputs the mode uses count: 引用's references and their pictures' 音色, 首尾帧's frames.
 */
export function paramSig(seg: SigInputs, prompt: string): string {
  const ref = seg.mode === "ref";
  return JSON.stringify([
    seg.mode, prompt.trim(),
    ref ? seg.refs : null,
    ref ? seg.refs.filter((r) => seg.refVoice[r]).map((r) => [r, seg.refVoice[r]]) : null,
    seg.mode === "frames" ? [seg.firstRes, seg.lastRes] : null,
    seg.durationSec, seg.model, seg.faceFix, seg.sharpen, seg.motion,
  ]);
}
