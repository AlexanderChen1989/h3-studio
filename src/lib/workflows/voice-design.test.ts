import { describe, expect, it } from "vitest";
import { DRAMA3 } from "./models";
import { buildVoiceDesign, CANDIDATES } from "./voice-design";

const args = { desc: "四十多岁的女性，慵懒沙哑", text: "这么晚了还往外跑。", lang: "中文普通话", seed: 7, outputPrefix: "h3v/jb_x" };

describe("buildVoiceDesign (AI 设计音色, Drama 3)", () => {
  it("loads Drama 3 once with its experts in RAM, and the codec", () => {
    const { workflow: wf } = buildVoiceDesign(args);
    expect(wf.m).toMatchObject({ class_type: "Drama3Loader", inputs: { model_name: DRAMA3.model, experts: "in RAM" } });
    expect(wf.c).toMatchObject({ class_type: "Drama3CodecLoader", inputs: { codec_name: DRAMA3.codec } });
  });

  it("speaks the 试听文本 as three candidates: the description as is, brighter, deeper — each saved on its own", () => {
    const { workflow: wf, samplerNode } = buildVoiceDesign(args);
    expect(CANDIDATES.map((c) => [c.k, c.note])).toEqual([["A", "贴近描述"], ["B", "更明亮"], ["C", "更低沉"]]);
    expect(wf.gA.inputs).toMatchObject({ model: ["m", 0], text: "[四十多岁的女性，慵懒沙哑] 这么晚了还往外跑。", seed: 7, temperature: 1, top_p: 0.9, top_k: 0 });
    expect(wf.gB.inputs).toMatchObject({ text: "[四十多岁的女性，慵懒沙哑，声音更明亮] 这么晚了还往外跑。", seed: 8 });
    expect(wf.gC.inputs).toMatchObject({ text: "[四十多岁的女性，慵懒沙哑，声音更低沉] 这么晚了还往外跑。", seed: 9 });
    expect(wf.dB).toMatchObject({ class_type: "Drama3Decode", inputs: { codec: ["c", 0], codes: ["gB", 0] } });
    expect(wf.sB).toMatchObject({ class_type: "SaveAudio", inputs: { audio: ["dB", 0], filename_prefix: "h3v/jb_x_B" } });
    expect(samplerNode).toBe("gA,gB,gC");
  });

  it("hints the language for 粤语 and English", () => {
    expect(buildVoiceDesign({ ...args, lang: "粤语", text: "咁夜仲出去？" }).workflow.gA.inputs.text).toBe("[四十多岁的女性，慵懒沙哑] 咁夜仲出去？ [language: yue]");
    expect(buildVoiceDesign({ ...args, lang: "English", text: "Out so late?" }).workflow.gA.inputs.text).toBe("[四十多岁的女性，慵懒沙哑] Out so late? [language: en]");
  });

  it("keeps the description one bracketed span (no nested brackets or line breaks) and refuses empty input", () => {
    expect(buildVoiceDesign({ ...args, desc: "少女[俏皮]\n声音【明亮】" }).workflow.gA.inputs.text).toBe("[少女，俏皮，声音，明亮] 这么晚了还往外跑。");
    expect(() => buildVoiceDesign({ ...args, desc: " " })).toThrow("描述");
    expect(() => buildVoiceDesign({ ...args, text: "" })).toThrow("试听文本");
  });
});
