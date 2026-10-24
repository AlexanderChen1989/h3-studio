/**
 * 对白 · TTS (design 2026-10-24): a segment's quoted lines become dialogue spoken by TTS in each role's 音色, and the
 * video prompt keeps only the picture and the lip-sync note. The rules follow the design's prototype (dlgExtract /
 * dlgStrip / autoBind).
 */
import type { DialogueLine, Emotion, Pace } from "./types";

export type Line = Pick<DialogueLine, "who" | "text">;

/** The 情绪 and 语速 a 对白 line can be given (AI 改写 picks from these; Ming's controls for them are in workflows/tts). */
export const EMOTIONS = ["中性", "高兴", "悲伤", "愤怒", "惊讶", "恐惧", "厌恶"] as const satisfies readonly Emotion[];
export const PACES = ["慢", "正常", "快"] as const satisfies readonly Pace[];
/** 语速 as a tempo change after synthesis (pitch kept): Ming ignores pace directions, and its pace task loses the voice. */
export const PACE_TEMPO: Record<Pace, number> = { 慢: 0.85, 正常: 1, 快: 1.15 };

const QUOTE = /[“「"]([^”」"]+)[”」"]/g;
/** What sits between a speaker and the words: verbs of speaking, and sounds heard from somewhere. */
const HEARD = /^.*(?:传来|响起|听见|听到)/;
const SAYS = /的?(?:喊声|声音|低声说|喘着气说|轻声说|喊道|大喊|说道|问道|说|道|问|喊)$/;

/** A 音色's role name: its name before 「 · 」 (「阿离 · 清冷女声」 speaks for 阿离). */
export const voiceAlias = (name: string): string => name.split(" · ")[0].trim();

/**
 * The quoted lines of `src` and who says each: a known name (全局主体, bound roles, 音色 names; the longest first) among
 * the 16 characters before the quote, else those characters without the speaking verb, else 旁白.
 */
export function extractDialogue(src: string, known: string[]): Line[] {
  const names = [...new Set(known.map((n) => n.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  const out: Line[] = [];
  for (const m of src.matchAll(QUOTE)) {
    let before = src.slice(Math.max(0, m.index - 16), m.index).replace(/[：:\s]+$/, "");
    before = (before.split(/[，。,；;！!？?”」]/).pop() ?? "").replace(HEARD, "").replace(SAYS, "").replace(/\s*(says|said|asks|shouts)$/i, "").trim();
    const who = names.find((n) => before.includes(n)) ?? (before ? before.slice(-4) : "旁白");
    out.push({ who, text: m[1].trim() });
  }
  return out;
}

/**
 * A new extraction's lines as 对白: a line with the same speaker and words as one before keeps its id, 情绪 and 语速
 * (each earlier line once); the others are new.
 */
export function carryOver(before: DialogueLine[], lines: Line[], newId: () => string): DialogueLine[] {
  const left = [...before];
  return lines.map((l) => {
    const i = left.findIndex((b) => b.who.trim() === l.who && b.text.trim() === l.text);
    if (i < 0) return { id: newId(), ...l };
    const [was] = left.splice(i, 1);
    return { ...was, who: l.who, text: l.text };
  });
}

/**
 * AI 改写's 情绪 and 语速 (`[{ id, emotion, pace }]`, as the model wrote them) on the lines not set in the 对白 panel.
 * Anything outside EMOTIONS / PACES, or for a line it does not have, is ignored.
 */
export function applyTones(lines: DialogueLine[], tones: unknown): DialogueLine[] {
  const byId = new Map<string, { emotion?: unknown; pace?: unknown }>();
  if (Array.isArray(tones)) for (const t of tones) if (t && typeof t === "object" && typeof t.id === "string") byId.set(t.id, t);
  return lines.map((l) => {
    const t = byId.get(l.id);
    if (!t || l.by === "user") return l;
    const emo = EMOTIONS.find((e) => e === t.emotion);
    const pace = PACES.find((p) => p === t.pace);
    return emo || pace ? { ...l, ...(emo ? { emo } : {}), ...(pace ? { pace } : {}), by: "ai" } : l;
  });
}

/** `src` with its quoted lines taken out (and the punctuation that led into them). */
export const stripDialogue = (src: string): string =>
  src.replace(/[：:]?\s*[“「"][^”」"]+[”」"]/g, "，").replace(/，+/g, "，").replace(/，([。！？!?])/g, "$1").replace(/[，\s]+$/, "");

/** Each unbound role named like a 音色 (its alias) gets that 音色; existing bindings stay. */
export function autoBind(bind: Record<string, string>, lines: Line[], voices: { id: string; name: string }[]): Record<string, string> {
  const out = { ...bind };
  for (const { who } of lines) {
    const w = who.trim();
    if (!w || out[w]) continue;
    const v = voices.find((x) => voiceAlias(x.name) === w);
    if (v) out[w] = v.id;
  }
  return out;
}

const LANG_TAG: Record<string, string> = { 粤语: "Cantonese", English: "English" };

/** The lines as H3 dialogue tags, one stable (Sn) per role, so the rewrite keeps them verbatim. */
function dialogueTags(lines: Line[], langOf: (who: string) => string | undefined): string {
  const roles = [...new Set(lines.map((l) => l.who.trim()))];
  return lines.map((l) => `(S${roles.indexOf(l.who.trim()) + 1})<d>[${LANG_TAG[langOf(l.who.trim()) ?? ""] ?? "Chinese"}] ${l.text.trim()}</d>`).join(" ");
}
const sentence = (s: string) => `${s}${/[。！？!?.]$/.test(s) || !s ? "" : "。"}`;

/**
 * What AI 改写 gets once the lines are taken out: the picture, the note that TTS dubbing carries the speech (lip-synced,
 * no subtitles), and the words as H3 dialogue tags.
 */
export function lipSyncPrompt(stripped: string, lines: Line[], langOf: (who: string) => string | undefined): string {
  return `${sentence(stripped)}人物对白由 TTS 配音提供，口型与配音同步，画面不出现字幕。台词：${dialogueTags(lines, langOf)}`;
}

/** 视频原生语音 (design 2026-10-24): the same, but H3 voices the lines itself as it generates the picture. */
export function nativeVoicePrompt(stripped: string, lines: Line[], langOf: (who: string) => string | undefined): string {
  return `${sentence(stripped)}人物对白由视频模型直接生成语音，口型同步，画面不出现字幕。台词：${dialogueTags(lines, langOf)}`;
}
