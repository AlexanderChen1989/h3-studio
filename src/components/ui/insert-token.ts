/**
 * 点击插入: put a tag like `@2` at the cursor (or over the selection), spaced off from a preceding word but not from
 * punctuation or whitespace before it. A space always follows the tag (one already there is reused; before a line
 * break it goes ahead of the break), and the cursor ends up after it, so typing never runs into the tag.
 */
export function insertToken(text: string, token: string, start: number, end: number): { value: string; caret: number } {
  const before = text.slice(0, start), after = text.slice(end);
  const pre = before && !/[\s\p{P}]$/u.test(before) ? " " : "";
  const post = /^[^\S\n]/.test(after) ? "" : " ";
  return { value: before + pre + token + post + after, caret: before.length + pre.length + token.length + 1 };
}
