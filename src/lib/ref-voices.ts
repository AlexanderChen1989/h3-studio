/**
 * 图片音色 (design 2026-10-25): in 引用, a picture of a person can carry a 音色 — the voice that person speaks with.
 * H3 takes it as an audio reference of its own (an <Audio N>, timbre only), so it counts toward H3's limits: at most
 * MAX_AUDIO_REFS audio references and MAX_REFS references in all. Audio references are numbered in reference order,
 * a picture's 音色 right where its picture stands.
 */
import type { Resource } from "./types";
import { MAX_REFS } from "./workflows/reference-inputs";

export const MAX_AUDIO_REFS = 3;
/** A picture's 音色: used (`on`), left out because the audio or the reference slots are full, or deleted since. */
export type RefVoiceState = "on" | "audFull" | "totFull" | "deleted";
/** One audio reference: an audio or 音色 among the references, or the 音色 of a picture (`imageVoice`). */
export type RefAudio = { refId: string; at: number; kind: "audio" | "voice" | "imageVoice"; res: Resource; voice?: Resource; audio: number };
export type RefVoices = {
  /** In <Audio N> order. */
  audios: RefAudio[];
  /** Per picture with a 音色 bound. */
  states: Record<string, { state: RefVoiceState; voice?: Resource; audio?: number }>;
  audioCount: number;
  total: number;
};

const isAudio = (r: Resource | undefined): boolean => !!r && (r.type === "audio" || r.type === "voice");

export function refVoices(refs: string[], refVoice: Record<string, string>, res: (id: string) => Resource | undefined): RefVoices {
  let audioCount = refs.filter((id) => isAudio(res(id))).length;
  let total = refs.length;
  const states: RefVoices["states"] = {};
  for (const id of refs) {
    const r = res(id);
    if (r?.type !== "image" || !refVoice[id]) continue;
    const v = res(refVoice[id]);
    const voice = v?.type === "voice" ? v : undefined;
    if (!voice) states[id] = { state: "deleted" };
    else if (audioCount >= MAX_AUDIO_REFS) states[id] = { state: "audFull", voice };
    else if (total >= MAX_REFS) states[id] = { state: "totFull", voice };
    else { audioCount++; total++; states[id] = { state: "on", voice }; }
  }
  const audios: RefAudio[] = [];
  refs.forEach((id, i) => {
    const r = res(id);
    if (r && isAudio(r)) audios.push({ refId: id, at: i + 1, kind: r.type === "voice" ? "voice" : "audio", res: r, ...(r.type === "voice" ? { voice: r } : {}), audio: audios.length + 1 });
    else if (r && states[id]?.state === "on") {
      states[id].audio = audios.length + 1;
      audios.push({ refId: id, at: i + 1, kind: "imageVoice", res: r, voice: states[id].voice, audio: audios.length + 1 });
    }
  });
  return { audios, states, audioCount, total };
}

/**
 * The H3 tag of each reference in @N order: pictures and videos counted by kind (pictures after `picOffset` 全局主体),
 * audio by its <Audio N>.
 */
export function refTagList(refs: string[], rv: RefVoices, res: (id: string) => Resource | undefined, picOffset = 0): string[] {
  let pic = picOffset, vid = 0;
  return refs.map((id) => {
    const r = res(id);
    if (isAudio(r)) return `<Audio ${rv.audios.find((a) => a.refId === id)!.audio}>`;
    return r?.type === "video" ? `<Video ${++vid}>` : `<Picture ${++pic}>`;
  });
}

/** The 音色 an AI 改写 writes into the prompt, as rewriteInputs keys them: reference, 音色 and its description. */
export const voiceSig = (rv: RefVoices): string[] => rv.audios.filter((a) => a.voice).map((a) => `${a.refId}:${a.voice!.id}:${a.voice!.description.trim()}`);
