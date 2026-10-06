import { describe, expect, it } from "vitest";
import { insertToken } from "./insert-token";

describe("点击插入 at the cursor", () => {
  it("inserts at the cursor with a space on each side and puts the cursor after it", () => {
    const text = "拿出保鲜袋，它咬了一口";
    const at = text.indexOf("它");
    expect(insertToken(text, "#2", at, at)).toEqual({ value: "拿出保鲜袋，#2 它咬了一口", caret: "拿出保鲜袋，#2 ".length });
    expect(insertToken("它咬了一口", "#1", 0, 0)).toEqual({ value: "#1 它咬了一口", caret: 3 });
  });
  it("adds a space before when the cursor follows a word, and reuses a space already after it", () => {
    expect(insertToken("站在 的车流旁", "@1", 2, 2)).toEqual({ value: "站在 @1 的车流旁", caret: 6 });
    expect(insertToken("站在的车流旁", "@1", 2, 2)).toEqual({ value: "站在 @1 的车流旁", caret: 6 });
  });
  it("always leaves a space after the tag, even before punctuation or a line break, so typing stays apart from it", () => {
    expect(insertToken("雨夜街口，镜头横移", "@1", 4, 4)).toEqual({ value: "雨夜街口 @1 ，镜头横移", caret: "雨夜街口 @1 ".length });
    expect(insertToken("第一行\n第二行", "@2", 3, 3)).toEqual({ value: "第一行 @2 \n第二行", caret: "第一行 @2 ".length });
  });
  it("appends at the end (the old behaviour) and replaces a selection", () => {
    expect(insertToken("人物站在", "#1", 4, 4)).toEqual({ value: "人物站在 #1 ", caret: 8 });
    expect(insertToken("", "#1", 0, 0)).toEqual({ value: "#1 ", caret: 3 });
    expect(insertToken("阿离撑伞", "#1", 0, 2)).toEqual({ value: "#1 撑伞", caret: 3 });
  });
});
