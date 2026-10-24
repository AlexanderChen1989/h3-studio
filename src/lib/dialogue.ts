/**
 * 对白 · TTS (design 2026-10-24): a segment's quoted lines become dialogue spoken by TTS in each role's 音色, and the
 * video prompt keeps only the picture and the lip-sync note. The rules follow the design's prototype (dlgExtract /
 * dlgStrip / autoBind).
 */
import type { DialogueLine } from "./types";

export type Line = Pick<DialogueLine, "who" | "text">;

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

/**
 * What AI 改写 gets once the lines are taken out: the picture, the note that TTS dubbing carries the speech (lip-synced,
 * no subtitles), and the words as H3 dialogue tags, one stable (Sn) per role, so the rewrite keeps them verbatim.
 */
export function lipSyncPrompt(stripped: string, lines: Line[], langOf: (who: string) => string | undefined): string {
  const roles = [...new Set(lines.map((l) => l.who.trim()))];
  const said = lines.map((l) => `(S${roles.indexOf(l.who.trim()) + 1})<d>[${LANG_TAG[langOf(l.who.trim()) ?? ""] ?? "Chinese"}] ${l.text.trim()}</d>`).join(" ");
  return `${stripped}${/[。！？!?.]$/.test(stripped) || !stripped ? "" : "。"}人物对白由 TTS 配音提供，口型与配音同步，画面不出现字幕。台词：${said}`;
}
