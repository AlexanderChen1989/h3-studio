export type RefKind = "image" | "video" | "audio";
const LABEL: Record<RefKind, string> = { image: "Picture", video: "Video", audio: "Audio" };

/** Tag for each ref position, numbered within its media type (matches graph wiring order). */
export function refTags(kinds: RefKind[]): string[] {
  const n: Record<RefKind, number> = { image: 0, video: 0, audio: 0 };
  return kinds.map((k) => `<${LABEL[k]} ${++n[k]}>`);
}

export function h3RefPrompt(prompt: string, kinds: RefKind[]): string {
  const tags = refTags(kinds);
  return prompt.replace(/@(\d+)/g, (m, d: string) => tags[Number(d) - 1] ?? m);
}

export function qwenRefPrompt(prompt: string, count: number): string {
  return prompt.replace(/@(?:Image\s*)?(\d+)/gi, (m, d: string) => {
    const i = Number(d);
    return i >= 1 && i <= count ? `<image${i}>` : m;
  });
}
