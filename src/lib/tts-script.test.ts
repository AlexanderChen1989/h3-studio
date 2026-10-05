import { describe, expect, it } from "vitest";
import { parseScript, voiceAlias } from "./tts-script";

const voices = [{ id: "vo1", name: "旁白 · 沉稳男声" }, { id: "vo2", name: "阿离 · 清冷女声" }];

describe("tts script", () => {
  it("derives aliases", () => {
    expect(voiceAlias("阿离 · 清冷女声")).toBe("阿离");
    expect(voiceAlias("Narrator")).toBe("Narrator");
  });
  it("assigns tagged and untagged lines", () => {
    const r = parseScript("[旁白] 夜色压低了整座城市。\n\n[阿离] 别回头。\n没有角色的一行", voices);
    expect(r.unmatched).toEqual([]);
    expect(r.lines.map((l) => [l.voiceId, l.who, l.text])).toEqual([
      ["vo1", "旁白", "夜色压低了整座城市。"],
      ["vo2", "阿离", "别回头。"],
      ["vo1", "旁白", "没有角色的一行"],
    ]);
    expect(r.lines[0].estSec).toBeGreaterThanOrEqual(2);
  });
  it("reports unknown roles and accepts full names", () => {
    const r = parseScript("[老陈] 你好\n[阿离 · 清冷女声] 走", voices);
    expect(r.unmatched).toEqual(["[老陈] 你好"]);
    expect(r.lines).toHaveLength(1);
  });
});
