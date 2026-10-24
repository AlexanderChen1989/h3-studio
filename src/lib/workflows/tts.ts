import type { Emotion } from "../types";
import { MING } from "./models";
import type { Graph, Workflow } from "./types";

/** A voice to clone: its reference clip (a ComfyUI input), the clip's exact transcript and its language (音色 · 语言). */
export type TtsRole = { refAudio: string; refText: string; lang?: string };
export type DialogueTtsArgs = { roles: TtsRole[]; lines: { role: number; text: string; emo?: Emotion }[]; seed: number; outputPrefix: string };

/** Silence between two lines (s), put in when the platform joins them. */
export const LINE_GAP = 0.25;

/**
 * How Ming 0.5B carries a line's 情绪 while cloning (2026-10-24, 2 voices × 6 emotions, emotion2vec+ and CAM++): a spoken
 * direction for 高兴 / 悲伤, the emotion task for 愤怒 / 惊讶. Both hold the voice about as well as a real person's
 * emotional speech holds theirs. Nothing carried 恐惧 or 厌恶, so those stay plainly cloned, like 中性.
 */
const DIRECTION: Partial<Record<Emotion, { zh: string; en: string }>> = {
  高兴: { zh: "开心地笑着说，语气轻快明亮。", en: "Speak happily, bright and cheerful, almost laughing." },
  悲伤: { zh: "悲伤地低声说，带着哭腔，语速很慢。", en: "Speak sadly and slowly, the voice breaking as if holding back tears." },
};
const EMOTION_TASK: Partial<Record<Emotion, string>> = { 愤怒: "angry", 惊讶: "surprised" };

/**
 * Ming TTS's task for a line in a voice of `lang`, spoken with `emo`. A task is one control: Cantonese needs the dialect
 * task, so a Cantonese voice speaks without its 情绪.
 */
export function lineTask(lang: string | undefined, emo?: Emotion): Record<string, string> {
  if (lang === "粤语") return { task: "dialect", "task.dialect": "Cantonese", language: "auto" };
  const language = lang === "English" ? "English" : "auto";
  const direction = emo && DIRECTION[emo];
  if (direction) return { task: "instruction", "task.instruction": language === "English" ? direction.en : direction.zh, language };
  const emotion = emo && EMOTION_TASK[emo];
  if (emotion) return { task: "emotion", "task.emotion": emotion, language };
  return { task: "speak", language };
}

/**
 * 对白 / TTS by Ming-3.0-tts 0.5B: each role is cloned from its reference clip and transcript (MingReferenceVoice), and
 * each line is spoken on its own in its role's voice and saved as `<prefix>_L<n>`. The platform levels each line, sets its
 * 语速 and joins them in order with LINE_GAP of silence (finalize), as ComfyUI has no node for the first two.
 */
export function buildDialogueMing(a: DialogueTtsArgs): Graph {
  if (!a.lines.length) throw new Error("台词脚本为空");
  const wf: Workflow = {
    m: { class_type: "UNETLoader", inputs: { unet_name: MING.tts, weight_dtype: "default" } },
    v: { class_type: "VAELoader", inputs: { vae_name: MING.vae } },
  };
  a.roles.forEach((r, i) => {
    wf[`ref${i}`] = { class_type: "LoadAudio", inputs: { audio: r.refAudio } };
    wf[`rv${i}`] = { class_type: "MingReferenceVoice", inputs: { vae: ["v", 0], audio: [`ref${i}`, 0], transcript: r.refText.trim(), max_seconds: 20 } };
  });
  a.lines.forEach((l, j) => {
    wf[`l${j}`] = {
      class_type: "MingTTS",
      inputs: {
        model: ["m", 0], text: l.text, ...lineTask(a.roles[l.role]?.lang, l.emo), seed: a.seed + j, cfg: 2, flow_steps: 10, temperature: 0, sigma: 0.25,
        split_text: true, max_fragment_length: 50, continuity: true, voice: [`rv${l.role}`, 0], vae: ["v", 0],
      },
    };
    wf[`d${j}`] = { class_type: "VAEDecodeAudio", inputs: { samples: [`l${j}`, 0], vae: ["v", 0] } };
    wf[`s${j}`] = { class_type: "SaveAudio", inputs: { audio: [`d${j}`, 0], filename_prefix: `${a.outputPrefix}_L${j}` } };
  });
  return { workflow: wf, samplerNode: a.lines.map((_, j) => `l${j}`).join(",") };
}
