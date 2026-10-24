import { describe, expect, it } from "vitest";
import type { Segment, SegmentRewrite } from "./types";
import { rewriteChanges, rewriteInputs } from "./rewrite-inputs";

type S = Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "rewrite" | "dlg" | "voiceSrc">;
const seg = (o: Partial<S> = {}): S => ({ mode: "ref", refs: ["r1", "r2"], firstRes: null, lastRes: null, rewrite: null, dlg: [], voiceSrc: "tts", ...o });
const rw = (inputs?: string): SegmentRewrite => ({ text: "t", model: "m", meta: "m", warnings: [], use: "rw", ...(inputs ? { inputs } : {}) });

describe("rewriteInputs — what an AI 改写 was written for", () => {
  it("keys a 引用 rewrite by the subjects' and references' images in order, a 首尾帧 one by its frames", () => {
    const k = rewriteInputs(seg(), ["a"]);
    expect(rewriteInputs(seg(), ["a"])).toBe(k);
    expect(rewriteInputs(seg({ refs: ["r2", "r1"] }), ["a"])).not.toBe(k);
    expect(rewriteInputs(seg(), ["a", "b"])).not.toBe(k);
    const f = rewriteInputs(seg({ mode: "frames", firstRes: "f1", lastRes: null }), []);
    expect(rewriteInputs(seg({ mode: "frames", firstRes: "f2", lastRes: null }), [])).not.toBe(f);
    // What a mode does not use is not part of it.
    expect(rewriteInputs(seg({ mode: "frames", firstRes: "f1", refs: ["x"] }), ["a"])).toBe(f);
    expect(rewriteInputs(seg({ mode: "text", refs: ["x"], firstRes: "f" }), ["a"])).toBe(rewriteInputs(seg({ mode: "text" }), []));
  });
});

describe("rewriteChanges — 改写稿已过期", () => {
  it("names what changed since the rewrite", () => {
    const at = rewriteInputs(seg(), ["a"]);
    expect(rewriteChanges(seg({ rewrite: rw(at) }), ["a"])).toEqual([]);
    expect(rewriteChanges(seg({ rewrite: rw(at), refs: ["r1", "r3"] }), ["a"])).toEqual(["片段素材"]);
    expect(rewriteChanges(seg({ rewrite: rw(at), refs: ["r1"] }), ["a", "b"])).toEqual(["全局主体", "片段素材"]);
    expect(rewriteChanges(seg({ rewrite: rw(at), mode: "text" }), [])).toEqual(["模式"]);
    const fr = rewriteInputs(seg({ mode: "frames", firstRes: "f1", lastRes: "l1" }), []);
    expect(rewriteChanges(seg({ mode: "frames", firstRes: "f1", lastRes: null, rewrite: rw(fr) }), [])).toEqual(["尾帧"]);
    expect(rewriteChanges(seg({ mode: "frames", firstRes: "f2", lastRes: "l1", rewrite: rw(fr) }), [])).toEqual(["首帧"]);
  });
  it("a segment that continues the previous take is written differently (衔接), so connecting or not is part of it", () => {
    const plain = rewriteInputs(seg(), ["a"]);
    expect(rewriteInputs(seg(), ["a"], false)).toBe(plain); // unchanged for segments that do not connect
    const linked = rewriteInputs(seg(), ["a"], true);
    expect(linked).not.toBe(plain);
    expect(rewriteChanges(seg({ rewrite: rw(plain) }), ["a"], true)).toEqual(["衔接"]);
    expect(rewriteChanges(seg({ rewrite: rw(linked) }), ["a"], false)).toEqual(["衔接"]);
    expect(rewriteChanges(seg({ rewrite: rw(linked) }), ["a"], true)).toEqual([]);
  });
  it("对白: the lines a rewrite writes as <d> are part of it; a segment without lines keys as before", () => {
    const lines = [{ id: "dl1", who: "阿离", text: "别回头。" }];
    expect(rewriteInputs(seg({ mode: "text" }), [])).toBe(JSON.stringify({ mode: "text" }));
    const at = rewriteInputs(seg({ mode: "text", dlg: lines }), []);
    expect(rewriteChanges(seg({ mode: "text", dlg: lines, rewrite: rw(at) }), [])).toEqual([]);
    expect(rewriteChanges(seg({ mode: "text", dlg: [{ ...lines[0], text: "快走。" }], rewrite: rw(at) }), [])).toEqual(["对白"]);
    expect(rewriteChanges(seg({ mode: "text", dlg: [{ ...lines[0], id: "dl9" }], rewrite: rw(at) }), [])).toEqual([]); // ids are not words
    // 对白来源: the rewrite keeps the lines for H3 to voice, or leaves them to the dubbing
    expect(rewriteChanges(seg({ mode: "text", dlg: lines, voiceSrc: "native", rewrite: rw(at) }), [])).toEqual(["对白来源"]);
    expect(rewriteInputs(seg({ mode: "text", voiceSrc: "native" }), [])).toBe(rewriteInputs(seg({ mode: "text" }), [])); // no lines, nothing to voice
  });

  it("finds nothing without a rewrite, or for one made before its inputs were recorded", () => {
    expect(rewriteChanges(seg(), ["a"])).toEqual([]);
    expect(rewriteChanges(seg({ rewrite: rw() }), ["a"])).toEqual([]);
  });
});
