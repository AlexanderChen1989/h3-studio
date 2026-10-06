export type RefKind = "image" | "video" | "audio";
const LABEL: Record<RefKind, string> = { image: "Picture", video: "Video", audio: "Audio" };

/** Tag for each ref position, numbered within its media type (matches graph wiring order). */
export function refTags(kinds: RefKind[]): string[] {
  const n: Record<RefKind, number> = { image: 0, video: 0, audio: 0 };
  return kinds.map((k) => `<${LABEL[k]} ${++n[k]}>`);
}

/**
 * `@n` → the segment ref's tag; `lead` 全局主体 pictures come first, so the segment's own pictures start after them.
 * `#n` (design v18) → the n-th ticked subject: its picture for generation, or `<Subject n>` for AI 改写.
 */
export function h3RefPrompt(prompt: string, kinds: RefKind[], lead = 0, subjects: "picture" | "subject" = "picture"): string {
  const tags = refTags([...Array<RefKind>(lead).fill("image"), ...kinds]).slice(lead);
  return prompt
    .replace(/#(\d+)/g, (m, d: string) => (Number(d) >= 1 && Number(d) <= lead ? (subjects === "subject" ? `<Subject ${Number(d)}>` : `<Picture ${Number(d)}>`) : m))
    .replace(/@(\d+)/g, (m, d: string) => tags[Number(d) - 1] ?? m);
}

export function qwenRefPrompt(prompt: string, count: number): string {
  return prompt.replace(/@(?:Image\s*)?(\d+)/gi, (m, d: string) => {
    const i = Number(d);
    return i >= 1 && i <= count ? `<image${i}>` : m;
  });
}
