import { DRAMA3 } from "./models";
import type { Graph, Workflow } from "./types";

/** AI 设计音色's three candidates (design 2026-10-24): the description as is, then nudged brighter and deeper. */
export const CANDIDATES = [
  { k: "A", note: "贴近描述", nudge: "" },
  { k: "B", note: "更明亮", nudge: "，声音更明亮" },
  { k: "C", note: "更低沉", nudge: "，声音更低沉" },
] as const;
export type CandidateKey = (typeof CANDIDATES)[number]["k"];

const LANG_HINT: Record<string, string> = { 粤语: " [language: yue]", English: " [language: en]" };

/**
 * Drama 3 reads a bracketed prefix as the line's style: one short span, no nested brackets or line breaks (report,
 * Appendix C). A description fits it once brackets and line breaks are commas.
 */
export const designSpan = (desc: string): string =>
  desc.replace(/[[\]【】\r\n]+/g, "，").replace(/，{2,}/g, "，").replace(/^，|，$/g, "").trim();

export type VoiceDesignArgs = { desc: string; text: string; lang: string; seed: number; outputPrefix: string };

/**
 * AI 设计音色 with Fish Audio Drama 3: with no reference voice it invents one per seed, and a description as the line's
 * style prefix steers who speaks (24/24 on gender and age, 2026-10-24). Each candidate speaks the 试听文本; the chosen
 * one becomes the 音色's reference clip, with the text as its transcript.
 */
export function buildVoiceDesign(a: VoiceDesignArgs): Graph {
  const desc = designSpan(a.desc);
  if (!desc) throw new Error("请先描述想要的音色");
  if (!a.text.trim()) throw new Error("请填写试听文本");
  const wf: Workflow = {
    m: { class_type: "Drama3Loader", inputs: { model_name: DRAMA3.model, experts: "in RAM", expert_cache_gb: 0, second_gpu: "none", split_layer: 0 } },
    c: { class_type: "Drama3CodecLoader", inputs: { codec_name: DRAMA3.codec } },
  };
  CANDIDATES.forEach(({ k, nudge }, i) => {
    wf[`g${k}`] = {
      class_type: "Drama3Generate",
      inputs: {
        model: ["m", 0], text: `[${desc}${nudge}] ${a.text.trim()}${LANG_HINT[a.lang] ?? ""}`, seed: a.seed + i,
        temperature: 1, top_p: 0.9, top_k: 0, max_frames: 600, split_long_text: true, speakers: "one take per line",
      },
    };
    wf[`d${k}`] = { class_type: "Drama3Decode", inputs: { codec: ["c", 0], codes: [`g${k}`, 0], shorten_long_pauses: true } };
    wf[`s${k}`] = { class_type: "SaveAudio", inputs: { audio: [`d${k}`, 0], filename_prefix: `${a.outputPrefix}_${k}` } };
  });
  return { workflow: wf, samplerNode: CANDIDATES.map(({ k }) => `g${k}`).join(",") };
}
