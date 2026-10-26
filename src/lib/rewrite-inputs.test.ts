import { describe, expect, it } from "vitest";
import type { Segment, SegmentRewrite } from "./types";
import { pictureDescs, rewriteChanges, rewriteInputs } from "./rewrite-inputs";

type S = Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "prompt" | "rewrite">;
const seg = (o: Partial<S> = {}): S => ({ mode: "ref", refs: ["r1", "r2"], firstRes: null, lastRes: null, prompt: "", rewrite: null, ...o });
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
  it("音色 (design 2026-10-25): which 音色 a 引用 rewrite writes in, and their descriptions, are part of it", () => {
    const voices = ["r1:vo1:清冷女声"];
    const at = rewriteInputs(seg(), [], false, voices);
    expect(rewriteChanges(seg({ rewrite: rw(at) }), [], false, voices)).toEqual([]);
    expect(rewriteChanges(seg({ rewrite: rw(at) }), [], false, ["r1:vo1:清冷女声，偏低"])).toEqual(["音色"]);
    expect(rewriteChanges(seg({ rewrite: rw(at) }), [], false, [])).toEqual(["音色"]);
    expect(rewriteInputs(seg(), [])).toBe(JSON.stringify({ mode: "ref", subjects: [], refs: ["r1", "r2"], prompt: "" })); // no 音色 key without 音色
    // keys a rewrite of before 2026-10-25 might hold (its 对白) are not a change
    expect(rewriteChanges(seg({ mode: "text", rewrite: rw(JSON.stringify({ mode: "text", dlg: ["阿离：走。"] })) }), [])).toEqual([]);
  });

  it("原文 (design 02, 2026-10-26): editing the prompt after the rewrite makes it stale; records from before do not", () => {
    const at = rewriteInputs(seg({ prompt: "@1 回头" }), []);
    expect(rewriteChanges(seg({ prompt: " @1 回头\n", rewrite: rw(at) }), [])).toEqual([]); // surrounding blanks are no edit
    expect(rewriteChanges(seg({ prompt: "@1 回头看", rewrite: rw(at) }), [])).toEqual(["原文"]);
    expect(rewriteChanges(seg({ prompt: "@1 回头看", refs: ["r1"], rewrite: rw(at) }), [])).toEqual(["片段素材", "原文"]);
    const before = JSON.stringify({ mode: "ref", subjects: [], refs: ["r1", "r2"] }); // recorded before 2026-10-26
    expect(rewriteChanges(seg({ prompt: "anything", rewrite: rw(before) }), [])).toEqual([]);
    expect(rewriteChanges(seg({ mode: "text", prompt: "新的", rewrite: rw(rewriteInputs(seg({ mode: "text", prompt: "旧的" }), [])) }), [])).toEqual(["原文"]);
  });

  it("finds nothing without a rewrite, or for one made before its inputs were recorded", () => {
    expect(rewriteChanges(seg(), ["a"])).toEqual([]);
    expect(rewriteChanges(seg({ rewrite: rw() }), ["a"])).toEqual([]);
  });
});

describe("图片描述 (mobile round 3)", () => {
  const res = (d: string) => (id: string) =>
    (({ r1: { type: "image", description: d }, r2: { type: "audio", description: "x" }, f1: { type: "image", description: ` ${d} ` } }) as Record<string, { type: "image" | "audio"; description: string }>)[id];
  it("lists the pictures the rewrite describes: 引用's images in order; 首尾帧 frames go to the LLM by name only", () => {
    expect(pictureDescs(seg(), res("短发"))).toEqual(["r1:短发"]);
    expect(pictureDescs(seg({ mode: "frames", firstRes: "f1", lastRes: "gone" }), res("短发"))).toEqual([]);
    expect(pictureDescs(seg({ mode: "text" }), res("短发"))).toEqual([]);
  });
  it("a 首尾帧 rewrite that recorded frame descriptions (round 3 before the review fix) does not go stale on them", () => {
    const f = seg({ mode: "frames", firstRes: "f1", lastRes: null });
    const was = JSON.stringify({ mode: "frames", first: "f1", last: null, prompt: "", descs: ["f1:短发"] });
    expect(rewriteChanges({ ...f, rewrite: rw(was) }, [], false, [], pictureDescs(f, res("长发")))).toEqual([]);
  });
  it("a changed picture description makes the rewrite stale", () => {
    const at = rewriteInputs(seg(), [], false, [], pictureDescs(seg(), res("短发")));
    expect(rewriteChanges(seg({ rewrite: rw(at) }), [], false, [], pictureDescs(seg(), res("短发")))).toEqual([]);
    expect(rewriteChanges(seg({ rewrite: rw(at) }), [], false, [], pictureDescs(seg(), res("长发")))).toEqual(["图片描述"]);
  });
  it("rewrites that did not record descriptions are left alone", () => {
    const old = rewriteInputs(seg(), []);
    expect(rewriteChanges(seg({ rewrite: rw(old) }), [], false, [], pictureDescs(seg(), res("长发")))).toEqual([]);
  });
});
