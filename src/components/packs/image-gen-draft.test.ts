import { describe, expect, it } from "vitest";
import { size } from "@/lib/image-size";
import { DEFAULT_DRAFT, parseDraft } from "./image-gen-draft";

describe("AI 生成图片 draft (kept in the browser)", () => {
  it("restores the last prompt, size and other settings", () => {
    const saved = {
      wf: "edit", model: "krea", prompt: "把 @1 改成雨夜", refs: ["rs_a", "rs_b"], count: 4,
      size: { t2i: size({ sm: "wh", cw: 1024, ch: 1536 }), edit: size({ sm: "cmp", ratio: "src", cmp: 1.5 }) }, seed: "42",
    };
    expect(parseDraft(saved)).toEqual(saved);
  });
  it("upgrades sizes saved before design v13", () => {
    const d = parseDraft({ size: { t2i: { mode: "custom", cw: 3, ch: 4, cmp: 2 }, edit: { mode: "preset", ratio: "src", mp: 2 } } });
    expect(d.size).toEqual({ t2i: size({ sm: "cmp", ratio: "3:4", cmp: 2 }), edit: size({ ratio: "src", mp: 2 }) });
  });
  it("falls back field by field when storage is empty, from an older version or broken", () => {
    expect(parseDraft(null)).toEqual(DEFAULT_DRAFT);
    expect(parseDraft("garbage")).toEqual(DEFAULT_DRAFT);
    const d = parseDraft({ prompt: "雨夜", count: 3, size: { t2i: { sm: "mp", ratio: "1:1", mp: 2 }, edit: "x" }, refs: [1, "rs_a"], wf: "video" });
    expect(d).toEqual({ ...DEFAULT_DRAFT, prompt: "雨夜", size: { ...DEFAULT_DRAFT.size, t2i: size({ ratio: "1:1", mp: 2 }) } });
    expect(parseDraft({ size: { t2i: { sm: "wh", cw: 9000, ch: 10 } } }).size.t2i).toEqual(DEFAULT_DRAFT.size.t2i);
  });
  it("starts like the dialog always did: 文生图 · Qwen · 16:9 1MP, edit follows @1", () => {
    expect(DEFAULT_DRAFT).toEqual({
      wf: "t2i", model: "qwen", prompt: "", refs: [], count: 1, seed: "",
      size: { t2i: size({ ratio: "16:9", mp: 1 }), edit: size({ ratio: "src", mp: 2 }) },
    });
  });
});
