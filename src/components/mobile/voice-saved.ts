"use client";
import type { Resource } from "@/lib/types";
import { api } from "../api";
import { segSubjects } from "../vm";
import { voiceFull } from "./mvm";
import { useM, type Bind, type ReturnTo } from "./shell";

/**
 * After a new 音色 is saved (上传 / AI 设计, round 3): from a segment (`bind`) it becomes that picture's 音色 unless the
 * audio slots are full; from a pack with 「返回片段」 pending the toast offers to use it there. Then every sheet closes.
 * `designBound`: the server already bound it (AI 设计 passes `bind` to save).
 */
export function useVoiceSaved() {
  const m = useM();
  const useFor = async (rt: ReturnTo, voice: Resource) => {
    const seg = m.latest().segments.find((x) => x.id === rt.segId);
    if (seg) await m.run(api.patch(`/api/segments/${rt.segId}`, { refVoice: { ...seg.refVoice, [rt.resId]: voice.id } }), `${rt.at} ${rt.label} 的音色 → ${voice.name}`);
    m.setReturnTo(null);
    m.go(`/mobile/v/${rt.videoId}/s/${rt.segId}`);
  };
  /** Whether the picture can take a 音色 now (it has one, or there is room). */
  const canBind = (bind: Bind): boolean => {
    const s = m.latest();
    const seg = s.segments.find((x) => x.id === bind.segId);
    return !!seg && !voiceFull(seg, bind.resId, s.resources, segSubjects(seg, s.subjects).length);
  };
  const saved = async (voice: Resource, packName: string, bind?: Bind, designBound?: boolean) => {
    let bound = !!designBound;
    if (bind && !designBound && canBind(bind)) {
      const seg = m.latest().segments.find((x) => x.id === bind.segId)!;
      bound = !!(await api.patch(`/api/segments/${bind.segId}`, { refVoice: { ...seg.refVoice, [bind.resId]: voice.id } }).catch(() => null));
    }
    await m.refresh();
    m.closeAll();
    const rt = m.returnTo;
    if (bind) m.toast(`音色「${voice.name}」已存入「${packName}」${bound ? `，并用作 ${bind.at} ${bind.label} 的音色` : " · 音频位已满，未绑定"}`);
    else m.toast(`音色「${voice.name}」已存入「${packName}」`, rt ? { label: `用于 ${rt.at} ${rt.label}`, fn: () => void useFor(rt, voice) } : undefined);
  };
  return { saved, canBind };
}
