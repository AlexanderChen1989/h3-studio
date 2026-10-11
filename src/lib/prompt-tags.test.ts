import { describe, expect, it } from "vitest";
import { h3RefPrompt, qwenRefPrompt, refTags, renumberRefs, toUnifiedRefs } from "./prompt-tags";

describe("prompt tags", () => {
  it("numbers tags per media type in ref order", () => {
    expect(refTags(["image", "video", "image", "audio"])).toEqual(["<Picture 1>", "<Video 1>", "<Picture 2>", "<Audio 1>"]);
  });
  it("maps @n to H3 tags and leaves unknown indices", () => {
    expect(h3RefPrompt("@1 撑伞站在 @2 的车流旁，@3 和 @12", ["image", "video"])).toBe("<Picture 1> 撑伞站在 <Video 1> 的车流旁，@3 和 @12");
  });
  it("maps @n to Qwen image tokens", () => {
    expect(qwenRefPrompt("把 @1 的人物换上 @2 的黑伞 @4", 2)).toBe("把 <image1> 的人物换上 <image2> 的黑伞 @4");
    expect(qwenRefPrompt("@Image 1 风格", 1)).toBe("<image1> 风格");
  });
});

describe("h3RefPrompt — one @N sequence, subjects first (design v19)", () => {
  it("maps @1…@k to the ticked subjects' pictures and @k+1… to the segment's references", () => {
    expect(h3RefPrompt("@1 撑着 @2 站在 @3 的车流旁，听 @4", ["image", "audio"], 2)).toBe("<Picture 1> 撑着 <Picture 2> 站在 <Picture 3> 的车流旁，听 <Audio 1>");
  });
  it("names subjects <Subject n> for AI 改写 and leaves unknown numbers and # alone", () => {
    expect(h3RefPrompt("@1 和 @3、@9，#1 颜色 #ff0000", ["video"], 2, "subject")).toBe("<Subject 1> 和 <Video 1>、@9，#1 颜色 #ff0000");
    expect(h3RefPrompt("@1 回头", ["image"], 0)).toBe("<Picture 1> 回头");
  });
  it("reads a full-width ＠ and full-width digits typed with a Chinese input method", () => {
    expect(h3RefPrompt("＠1 撑着 ＠２ 站在 @3 旁", ["image", "video"], 1)).toBe("<Picture 1> 撑着 <Picture 2> 站在 <Video 1> 旁");
    expect(h3RefPrompt("＠1 回头", ["image"], 1, "subject")).toBe("<Subject 1> 回头");
  });
});

describe("renumberRefs — 增删时自动重排 (design v19)", () => {
  it("follows each item to its new number and drops the tags of removed items", () => {
    expect(renumberRefs("@1 撑着 @2 站在 @3 旁", ["s:a", "s:b", "r:x"], ["s:b", "r:x"])).toBe("撑着 @1 站在 @2 旁");
    expect(renumberRefs("@1 站在 @2 旁", ["s:a", "r:x"], ["s:a", "s:b", "r:x"])).toBe("@1 站在 @3 旁");
    expect(renumberRefs("＠1 撑着 ＠２ 旁", ["s:a", "r:x"], ["r:x"])).toBe("撑着 @1 旁");
    expect(renumberRefs("@1 和 @7", ["r:x"], ["s:a", "r:x"])).toBe("@2 和 @7");
    expect(renumberRefs("  @1  不变", ["r:x"], ["r:x"])).toBe("  @1  不变"); // same order: untouched
  });
});

describe("toUnifiedRefs — prompts written before design v19", () => {
  it("turns #n into @n and shifts the old @n after the ticked subjects", () => {
    expect(toUnifiedRefs("#2 撑着 #1 站在 @1 的车流旁，#ff0000、#3", 2, 1)).toBe("@2 撑着 @1 站在 @3 的车流旁，#ff0000、#3");
    expect(toUnifiedRefs("@1 在 @2 里奔跑", 0, 2)).toBe("@1 在 @2 里奔跑");
  });
});
