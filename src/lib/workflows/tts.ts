import { MING } from "./models";
import type { Graph, Workflow } from "./types";

/** A voice to clone: its reference clip (a ComfyUI input), the clip's exact transcript and its language (音色 · 语言). */
export type TtsRole = { refAudio: string; refText: string; lang?: string };
export type DialogueTtsArgs = { roles: TtsRole[]; lines: { role: number; text: string }[]; seed: number; outputPrefix: string };

/** Silence between two lines (s). */
export const LINE_GAP = 0.25;

/** Ming TTS's task for a line in a voice of `lang`: Cantonese is its dialect task; other languages it speaks as told. */
export function lineTask(lang: string | undefined): Record<string, string> {
  if (lang === "粤语") return { task: "dialect", "task.dialect": "Cantonese", language: "auto" };
  return { task: "speak", language: lang === "English" ? "English" : "auto" };
}

/**
 * 对白 / TTS by Ming-3.0-tts 0.5B: each role is cloned from its reference clip and transcript (MingReferenceVoice), each
 * line is spoken on its own in its role's voice, and the lines are joined in order with LINE_GAP of silence.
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
        model: ["m", 0], text: l.text, ...lineTask(a.roles[l.role]?.lang), seed: a.seed + j, cfg: 2, flow_steps: 10, temperature: 0, sigma: 0.25,
        split_text: true, max_fragment_length: 50, continuity: true, voice: [`rv${l.role}`, 0], vae: ["v", 0],
      },
    };
    wf[`d${j}`] = { class_type: "VAEDecodeAudio", inputs: { samples: [`l${j}`, 0], vae: ["v", 0] } };
  });
  let out = "d0";
  if (a.lines.length > 1) wf.gap = { class_type: "EmptyAudio", inputs: { duration: LINE_GAP, sample_rate: 44100, channels: 1 } };
  for (let j = 1; j < a.lines.length; j++) {
    wf[`g${j}`] = { class_type: "AudioConcat", inputs: { audio1: [out, 0], audio2: ["gap", 0], direction: "after" } };
    wf[`c${j}`] = { class_type: "AudioConcat", inputs: { audio1: [`g${j}`, 0], audio2: [`d${j}`, 0], direction: "after" } };
    out = `c${j}`;
  }
  wf.save = { class_type: "SaveAudio", inputs: { audio: [out, 0], filename_prefix: a.outputPrefix } };
  return { workflow: wf, samplerNode: a.lines.map((_, j) => `l${j}`).join(",") };
}
