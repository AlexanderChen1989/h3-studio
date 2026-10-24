export type RefKind = "image" | "video" | "audio";
const LABEL: Record<RefKind, string> = { image: "Picture", video: "Video", audio: "Audio" };

/** Tag for each ref position, numbered within its media type (matches graph wiring order). */
export function refTags(kinds: RefKind[]): string[] {
  const n: Record<RefKind, number> = { image: 0, video: 0, audio: 0 };
  return kinds.map((k) => `<${LABEL[k]} ${++n[k]}>`);
}

/** `@n`, also as typed with a Chinese input method: a full-width ＠ and full-width digits. */
const REF_TAG = /[@＠]([0-9０-９]+)/g;
const refNum = (d: string): number => Number(d.replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10)));

/**
 * 引用 mode (design v19): one @N sequence — the video's `lead` 全局主体 first (@1…@k), then the segment's own references.
 * Subjects become their picture for generation, or `<Subject n>` for AI 改写; references keep their media tags.
 */
export function h3RefPrompt(prompt: string, kinds: RefKind[], lead = 0, subjects: "picture" | "subject" = "picture"): string {
  return withRefTags(prompt, refTags([...Array<RefKind>(lead).fill("image"), ...kinds]), lead, subjects);
}
/** h3RefPrompt with each @N's tag given (subjects first): audio numbers can interleave with pictures' 音色 (ref-voices). */
export function withRefTags(prompt: string, tags: string[], lead = 0, subjects: "picture" | "subject" = "picture"): string {
  return prompt.replace(REF_TAG, (m, d: string) => {
    const n = refNum(d);
    if (n >= 1 && n <= lead && subjects === "subject") return `<Subject ${n}>`;
    return tags[n - 1] ?? m;
  });
}

/**
 * 增删时自动重排 (design v19): `@n` follows its item (keyed e.g. "s:<subject id>" / "r:<resource id>") from the old order
 * to the new one; the tag of a removed item is dropped. Numbers beyond the old list are left alone.
 */
export function renumberRefs(prompt: string, oldKeys: string[], newKeys: string[]): string {
  if (oldKeys.length === newKeys.length && oldKeys.every((k, i) => k === newKeys[i])) return prompt;
  return prompt
    .replace(REF_TAG, (m, d: string) => {
      const key = oldKeys[refNum(d) - 1];
      if (!key) return m;
      const j = newKeys.indexOf(key);
      return j < 0 ? "" : `@${j + 1}`;
    })
    .replace(/ {2,}/g, " ")
    .replace(/^ +/, "");
}

/** renumberRefs keys for a 引用 prompt: the video's subjects, then the segment's own references (design v27). */
export const refKeys = (subjectIds: string[], refs: string[]): string[] => [...subjectIds.map((x) => `s:${x}`), ...refs.map((x) => `r:${x}`)];

/** Prompts written before design v19: `#n` was the n-th ticked subject and `@n` the n-th segment reference. */
export function toUnifiedRefs(prompt: string, subjects: number, refs: number): string {
  return prompt.replace(/([#@])(\d+)/g, (m, sign: string, d: string) => {
    const n = Number(d);
    if (sign === "#") return n >= 1 && n <= subjects ? `@${n}` : m;
    return n >= 1 && n <= refs ? `@${n + subjects}` : m;
  });
}

export function qwenRefPrompt(prompt: string, count: number): string {
  return prompt.replace(/@(?:Image\s*)?(\d+)/gi, (m, d: string) => {
    const i = Number(d);
    return i >= 1 && i <= count ? `<image${i}>` : m;
  });
}
