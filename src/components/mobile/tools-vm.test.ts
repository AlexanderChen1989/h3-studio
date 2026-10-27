import { describe, expect, it } from "vitest";
import { DEFAULT_FEATURES } from "@/lib/recipes";
import { job } from "./fixtures";
import { aiBody, aiIssue, aiModels, aiRatios, aiSize, aiSizeLabel, AI_PX, DEFAULT_AI, designKey, parseAiDraft, fsNext, imageLeft, newPackIssue, packSources, toggleAll, voiceIssue, type AiDraft } from "./tools-vm";

const draft = (o: Partial<AiDraft> = {}): AiDraft => ({ wf: "t2i", model: "qwen", prompt: "雨夜霓虹", count: 1, ratio: "16:9", px: "1", cmp: 2, cw: "1280", ch: "720", rand: true, seed: "", refs: [], packId: "p1", ...o });

describe("AI 生成图片 (round 3)", () => {
  it("what is left this month: my generating images are held", () => {
    const jobs = [job({ kind: "image" }), job({ kind: "image", ownerId: "u2" }), job({ kind: "segment" })];
    expect(imageLeft({ id: "u1", quotaImages: 200 }, 171, jobs)).toBe(28);
    expect(imageLeft({ id: "u1", quotaImages: 10 }, 12, [])).toBe(0);
  });
  it("比例: every desktop preset; 跟随原图 only for 引用编辑", () => {
    expect(aiRatios("t2i")).toEqual(["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"]);
    expect(aiRatios("edit")).toEqual(["src", "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"]);
  });
  it("尺寸: the desktop MP levels, 0.5 and 1.5 MP as pixel counts, 自定义像素数 and 自定义宽 × 高", () => {
    expect(AI_PX.map((o) => o.v)).toEqual(["0.5", "1", "1.5", "2", "2.4", "cmp", "wh"]);
    expect(aiSize(draft())).toMatchObject({ sm: "mp", ratio: "16:9", mp: 1 });
    expect(aiSize(draft({ px: "2.4", ratio: "21:9" }))).toMatchObject({ sm: "mp", ratio: "21:9", mp: 2.4 });
    expect(aiSize(draft({ px: "0.5", ratio: "9:16" }))).toMatchObject({ sm: "cmp", ratio: "9:16", cmp: 0.5 });
    expect(aiSize(draft({ px: "1.5", ratio: "3:2" }))).toMatchObject({ sm: "cmp", ratio: "3:2", cmp: 1.5 });
    expect(aiSize(draft({ px: "cmp", cmp: 1.8 }))).toMatchObject({ sm: "cmp", ratio: "16:9", cmp: 1.8 });
    expect(aiSize(draft({ px: "wh", cw: "1000", ch: "1500" }))).toMatchObject({ sm: "wh", cw: 1000, ch: 1500 });
    expect(aiSizeLabel(draft({ px: "1.5", ratio: "1:1" }))).toBe("1216×1216");
    expect(aiSizeLabel(draft({ px: "wh", cw: "1000", ch: "1500" }))).toBe("992×1504");
  });
  it("跟随原图 follows the first reference, except with 自定义宽 × 高", () => {
    expect(aiSize(draft({ wf: "edit", ratio: "src", px: "2" }))).toMatchObject({ sm: "mp", ratio: "src", mp: 2 });
    expect(aiSizeLabel(draft({ wf: "edit", ratio: "src" }))).toBe("跟随第 1 张参考图");
    expect(aiSizeLabel(draft({ wf: "edit", ratio: "src", px: "wh", cw: "768", ch: "1024" }))).toBe("768×1024");
  });
  it("a custom size out of range blocks 生成", () => {
    expect(aiIssue(draft({ px: "wh", cw: "100", ch: "720" }), 5)).toBe("宽高范围 256–4096 像素");
    expect(aiIssue(draft({ px: "wh", cw: "", ch: "720" }), 5)).toBe("宽高范围 256–4096 像素");
    expect(aiIssue(draft({ px: "wh", cw: "2048", ch: "2048" }), 5)).toBe("宽 × 高不能超过 2.4 MP");
    expect(aiSizeLabel(draft({ px: "wh", cw: "100", ch: "720" }))).toBe("—");
  });
  it("why it cannot be submitted yet, in the design's order", () => {
    expect(aiIssue(draft({ prompt: " " }), 5)).toBe("先写提示词");
    expect(aiIssue(draft({ wf: "edit", prompt: "" }), 5)).toBe("先写编辑指令");
    expect(aiIssue(draft({ wf: "edit" }), 5)).toBe("引用编辑需要至少 1 张参考图");
    expect(aiIssue(draft({ count: 4 }), 3)).toBe("本月图片额度不足");
    expect(aiIssue(draft(), 1)).toBeNull();
  });
  it("reopens with the last input (kept in this browser), so 生成 again needs no retyping", () => {
    const saved = draft({ wf: "edit", model: "moss", prompt: "让 @1 撑伞", count: 4, ratio: "21:9", px: "wh", cmp: 1.3, cw: "1024", ch: "1536", rand: false, seed: "42", refs: ["r1", "r2"], packId: "p2" });
    expect(parseAiDraft(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });
  it("a stored draft falls back field by field when empty, from an older version or broken", () => {
    expect(parseAiDraft(null)).toEqual(DEFAULT_AI);
    expect(parseAiDraft("garbage")).toEqual(DEFAULT_AI);
    expect(parseAiDraft({ prompt: "雨夜", count: 3, ratio: "5:4", px: "3", cmp: 9, cw: "12px", refs: ["a", "b", "c", "d"], wf: "video", rand: "no" })).toEqual({ ...DEFAULT_AI, prompt: "雨夜" });
    expect(parseAiDraft({ wf: "t2i", ratio: "src" }).ratio).toBe("16:9");
    expect(DEFAULT_AI).toMatchObject({ wf: "t2i", model: "qwen", prompt: "", count: 1, ratio: "16:9", px: "1", rand: true, refs: [] });
  });
  it("models follow the feature switches; 引用编辑 is Qwen only", () => {
    const c = { features: { ...DEFAULT_FEATURES, krea: false, moss: true } };
    expect(aiModels(c).map((m) => m.v)).toEqual(["qwen", "moss"]);
    expect(aiModels({ features: { ...c.features, krea: true, moss: false } }).map((m) => m.v)).toEqual(["qwen", "krea"]);
  });
  it("the request body: edit forces Qwen and sends its references; a seed only when not random", () => {
    expect(aiBody(draft({ wf: "edit", model: "krea", refs: ["r1", "r2"], ratio: "src" }))).toMatchObject({ workflow: "edit", model: "qwen", refIds: ["r1", "r2"], count: 1, packId: "p1", size: { ratio: "src" } });
    expect(aiBody(draft())).not.toHaveProperty("seed");
    expect(aiBody(draft({ rand: false, seed: "42" }))).toMatchObject({ seed: 42, refIds: [] });
    expect(aiBody(draft({ rand: false, seed: "" }))).not.toHaveProperty("seed");
  });
});

describe("音色 (round 3)", () => {
  it("candidates go stale when the description, preview text or language change (闭环 08)", () => {
    expect(designKey("低沉", "站住！", "中文普通话")).toBe(designKey(" 低沉 ", "站住！", "中文普通话"));
    expect(designKey("低沉", "站住！", "粤语")).not.toBe(designKey("低沉", "站住！", "中文普通话"));
  });
  it("what is missing before saving, in the design's order", () => {
    expect(voiceIssue({ kind: "design", desc: "", name: "x" })).toBe("音色描述不能为空");
    expect(voiceIssue({ kind: "design", desc: "低沉", name: "x", cands: false })).toBe("先生成候选并试听");
    expect(voiceIssue({ kind: "design", desc: "低沉", name: "x", cands: true, pick: null })).toBe("选择一个候选");
    expect(voiceIssue({ kind: "design", desc: "低沉", name: " · ", cands: true, pick: "A" })).toBe("填写音色名称");
    expect(voiceIssue({ kind: "design", desc: "低沉", name: "追兵 · ", cands: true, pick: "A" })).toBeNull();
    expect(voiceIssue({ kind: "design", desc: "低沉", name: "追兵", cands: true, pick: "A" })).toBeNull();
    expect(voiceIssue({ kind: "upload", desc: "", name: "", hasFile: false })).toBe("选择一段参考音频");
    expect(voiceIssue({ kind: "upload", desc: "", name: "", hasFile: true })).toBe("填写音色名称");
    expect(voiceIssue({ kind: "upload", desc: "", name: "老陈", hasFile: true })).toBe("音色描述不能为空");
  });
});

describe("资源包 tools (round 3)", () => {
  it("the sources a pack holds, in label order", () => {
    expect(packSources([{ source: "camera" }, { source: "upload" }, { source: "comfy" }, { source: "upload" }])).toEqual(["upload", "comfy", "camera"]);
  });
  it("a new pack needs a name not used yet", () => {
    expect(newPackIssue(" ", [])).toBe("填写名称后才能创建");
    expect(newPackIssue("角色 · 阿离 ", [{ name: "角色 · 阿离" }])).toBe("已有同名资源包");
    expect(newPackIssue("道具", [{ name: "角色 · 阿离" }])).toBeNull();
  });
  it("FaceSwap picks fill the slot in focus, then move to the empty one; picking the other slot's image swaps it out", () => {
    let s = fsNext({ face: null, body: null, slot: "face" }, "a");
    expect(s).toEqual({ face: "a", body: null, slot: "body" });
    s = fsNext(s, "b");
    expect(s).toEqual({ face: "a", body: "b", slot: "body" });
    expect(fsNext(s, "a")).toEqual({ face: null, body: "a", slot: "body" });
  });
  it("全选 / 全不选 over a list", () => {
    expect(toggleAll(["a", "b"], { a: true })).toEqual({ a: true, b: true });
    expect(toggleAll(["a", "b"], { a: true, b: true, c: true })).toEqual({ a: false, b: false, c: true });
  });
});
