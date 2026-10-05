import { S2_MODEL } from "./models";
import type { Graph, Workflow } from "./types";

export type TtsRole = { refAudio: string; refText: string };
export type DialogueTtsArgs = { roles: TtsRole[]; lines: { role: number; text: string }[]; language: string; seed: number; outputPrefix: string; model?: string };

export function ttsLanguage(lang: string): string {
  if (/^(中文|普通话|粤语)|chinese/i.test(lang)) return "zh";
  if (/^(english|英语)/i.test(lang)) return "en";
  return "auto";
}

/** FishAudio S2 multi-speaker; the node needs ≥ 2 speakers, so a single voice is duplicated. */
export function buildDialogueTts(a: DialogueTtsArgs): Graph {
  if (!a.lines.length) throw new Error("台词脚本为空");
  if (a.roles.length < 1 || a.roles.length > 10) throw new Error("音色数量须为 1–10 个");
  const roles = a.roles.length === 1 ? [a.roles[0], a.roles[0]] : a.roles;
  const wf: Workflow = {};
  const inputs: Record<string, unknown> = {
    model_path: a.model ?? S2_MODEL, text: a.lines.map((l) => `[speaker_${l.role + 1}]: ${l.text}`).join("\n"), language: a.language,
    device: "auto", precision: "auto", attention: "sage_attention", max_new_tokens: 0, chunk_length: 200,
    temperature: 0.7, top_p: 0.7, repetition_penalty: 1.2, seed: a.seed, keep_model_loaded: true,
    offload_to_cpu: true, compile_model: false, pause_after_speaker: 0.3, num_speakers: String(roles.length),
  };
  roles.forEach((r, i) => {
    wf[`ref${i + 1}`] = { class_type: "LoadAudio", inputs: { audio: r.refAudio } };
    inputs[`num_speakers.speaker_${i + 1}_ref_text`] = r.refText.trim();
    inputs[`num_speakers.speaker_${i + 1}_audio`] = [`ref${i + 1}`, 0];
  });
  wf.tts = { class_type: "FishS2MultiSpeakerTTS", inputs };
  wf.save = { class_type: "SaveAudio", inputs: { audio: ["tts", 0], filename_prefix: a.outputPrefix } };
  return { workflow: wf, samplerNode: "tts" };
}
