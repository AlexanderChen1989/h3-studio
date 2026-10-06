import { describe, expect, it } from "vitest";
import { h3RefPrompt, qwenRefPrompt, refTags } from "./prompt-tags";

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

describe("h3RefPrompt — #n 全局主体 (design v18)", () => {
  it("maps #n to the n-th ticked subject's picture and shifts the segment's @n after them", () => {
    expect(h3RefPrompt("#1 撑着 #2 站在 @1 的车流旁，听 @2", ["image", "audio"], 2)).toBe("<Picture 1> 撑着 <Picture 2> 站在 <Picture 3> 的车流旁，听 <Audio 1>");
  });
  it("can name subjects as <Subject n> (for AI 改写) and leaves unknown numbers alone", () => {
    expect(h3RefPrompt("#1 和 #3 以及 #12、颜色 #ff0000", [], 2, "subject")).toBe("<Subject 1> 和 #3 以及 #12、颜色 #ff0000");
    expect(h3RefPrompt("#1 回头", ["image"], 0)).toBe("#1 回头");
  });
});
