import { describe, expect, it } from "vitest";
import { autoBind, extractDialogue, lipSyncPrompt, nativeVoicePrompt, stripDialogue } from "./dialogue";

const S4 = "阿离奔入巷口，镜头跟随，水花四溅。阿离喘着气说：“别回头，他们已经跟上来了。”远处传来追兵的喊声：“站住！”";

describe("extractDialogue (对白 · TTS)", () => {
  it("takes the quoted lines and who says them, as in the design's example", () => {
    expect(extractDialogue(S4, ["阿离", "黑伞"])).toEqual([{ who: "阿离", text: "别回头，他们已经跟上来了。" }, { who: "追兵", text: "站住！" }]);
  });
  it("matches a known name anywhere before the quote, the longest first", () => {
    expect(extractDialogue("雨夜，阿离的哥哥阿离二低声说：“走。”", ["阿离", "阿离二"])).toEqual([{ who: "阿离二", text: "走。" }]);
  });
  it("reads corner and straight quotes; an unnamed line is the narrator's", () => {
    expect(extractDialogue("老陈「这条巷子我走了三十年。」", [])).toEqual([{ who: "老陈", text: "这条巷子我走了三十年。" }]);
    expect(extractDialogue("“下雨了。”镜头拉远。", [])).toEqual([{ who: "旁白", text: "下雨了。" }]);
    expect(extractDialogue('Emma says: "Here we go again."', ["Emma"])).toEqual([{ who: "Emma", text: "Here we go again." }]);
  });
  it("finds nothing in a prompt without quotes", () => {
    expect(extractDialogue("阿离奔入巷口，镜头跟随。", ["阿离"])).toEqual([]);
  });
});

describe("stripDialogue", () => {
  it("leaves the picture description, the lines taken out", () => {
    expect(stripDialogue(S4)).toBe("阿离奔入巷口，镜头跟随，水花四溅。阿离喘着气说，远处传来追兵的喊声");
    expect(stripDialogue("阿离低声说：“别回头。”镜头推近。")).toBe("阿离低声说，镜头推近。");
  });
});

describe("autoBind", () => {
  const voices = [{ id: "vo1", name: "阿离 · 清冷女声" }, { id: "vo2", name: "旁白 · 沉稳男声" }];
  it("binds a role to the 音色 named after it, keeping existing bindings", () => {
    const lines = [{ who: "阿离", text: "a" }, { who: "旁白", text: "b" }, { who: "追兵", text: "c" }];
    expect(autoBind({ 旁白: "vo9" }, lines, voices)).toEqual({ 旁白: "vo9", 阿离: "vo1" });
  });
});

describe("lipSyncPrompt", () => {
  it("tells H3 the dubbing carries the lines (no subtitles) and keeps the words as <d> per speaker", () => {
    const lines = [{ who: "阿离", text: "别回头。" }, { who: "追兵", text: "站住！" }, { who: "阿离", text: "快走。" }];
    expect(lipSyncPrompt("阿离奔入巷口。", lines, (who) => (who === "追兵" ? "粤语" : "中文普通话"))).toBe(
      "阿离奔入巷口。人物对白由 TTS 配音提供，口型与配音同步，画面不出现字幕。台词：(S1)<d>[Chinese] 别回头。</d> (S2)<d>[Cantonese] 站住！</d> (S1)<d>[Chinese] 快走。</d>",
    );
  });
});

describe("nativeVoicePrompt (视频原生语音)", () => {
  it("tells H3 to voice the lines itself (no subtitles) and keeps the words as <d> per speaker", () => {
    const lines = [{ who: "阿离", text: "别回头。" }, { who: "追兵", text: "站住！" }];
    expect(nativeVoicePrompt("阿离奔入巷口。", lines, () => undefined)).toBe(
      "阿离奔入巷口。人物对白由视频模型直接生成语音，口型同步，画面不出现字幕。台词：(S1)<d>[Chinese] 别回头。</d> (S2)<d>[Chinese] 站住！</d>",
    );
  });
});
