/**
 * 点击插入: put a tag like `#1` / `@2` at the cursor (or over the selection), spaced off from neighbouring words but
 * not from punctuation or existing whitespace; the cursor ends up after the tag and its space.
 */
export function insertToken(text: string, token: string, start: number, end: number): { value: string; caret: number } {
  const before = text.slice(0, start), after = text.slice(end);
  const pre = before && !/[\s\p{P}]$/u.test(before) ? " " : "";
  const post = after === "" || !/^[\s\p{P}]/u.test(after) ? " " : "";
  const value = before + pre + token + post + after;
  return { value, caret: before.length + pre.length + token.length + (post || /^\s/.test(after) ? 1 : 0) };
}
