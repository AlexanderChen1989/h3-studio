export type ScriptVoice = { id: string; name: string };
export type ScriptLine = { voiceId: string; who: string; text: string; estSec: number };

export const voiceAlias = (name: string): string => name.split(" · ")[0].trim();

export function estimateSpeechSec(text: string): number {
  const cjk = (text.match(/[㐀-鿿]/g) ?? []).length;
  const words = text.replace(/[㐀-鿿]/g, " ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(cjk / 4.5 + words / 2.5));
}

/** Lines are `[角色] 台词`; untagged lines use the first selected voice. */
export function parseScript(script: string, voices: ScriptVoice[]): { lines: ScriptLine[]; unmatched: string[] } {
  const lines: ScriptLine[] = [];
  const unmatched: string[] = [];
  for (const raw of script.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^\[([^\]]{1,40})\]\s*(.*)$/.exec(line);
    const tag = m?.[1].trim();
    const text = (m ? m[2] : line).trim();
    if (!text) continue;
    const voice = tag ? voices.find((v) => voiceAlias(v.name) === tag || v.name === tag) : voices[0];
    if (!voice) {
      unmatched.push(line);
      continue;
    }
    lines.push({ voiceId: voice.id, who: voiceAlias(voice.name), text, estSec: estimateSpeechSec(text) });
  }
  return { lines, unmatched };
}
