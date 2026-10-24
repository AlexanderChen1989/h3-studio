import { describe, expect, it } from "vitest";
import { toggleTag } from "./VoiceDesignDialog";

describe("AI 设计音色 tags", () => {
  it("add a tag to the description with a comma, and take it out again", () => {
    expect(toggleTag("", "少女")).toBe("少女");
    expect(toggleTag("二十出头的女性，", "清冷")).toBe("二十出头的女性，清冷");
    expect(toggleTag("少女，清冷，语速偏慢", "清冷")).toBe("少女，语速偏慢");
    expect(toggleTag("少女，清冷", "少女")).toBe("清冷");
  });
});
