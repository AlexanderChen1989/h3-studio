import { describe, expect, it } from "vitest";
import { MING } from "./models";
import { buildDialogueMing, lineTask } from "./tts";

const roles = [{ refAudio: "h3v_jb_v0.wav", refText: "夜色压低了城市" }, { refAudio: "h3v_jb_v1.wav", refText: "别回头", lang: "粤语" }];

describe("buildDialogueMing", () => {
  it("clones each role from its reference clip and transcript", () => {
    const { workflow: wf } = buildDialogueMing({ roles, lines: [{ role: 0, text: "夜色。" }], seed: 42, outputPrefix: "h3v/jb_3" });
    expect(wf.m.inputs).toMatchObject({ unet_name: MING.tts });
    expect(wf.v.inputs).toMatchObject({ vae_name: MING.vae });
    expect(wf.ref0.inputs.audio).toBe("h3v_jb_v0.wav");
    expect(wf.rv1).toMatchObject({ class_type: "MingReferenceVoice", inputs: { audio: ["ref1", 0], transcript: "别回头", vae: ["v", 0] } });
  });

  it("speaks each line with its role's voice, one seed per line, and decodes it", () => {
    const { workflow: wf, samplerNode } = buildDialogueMing({ roles, lines: [{ role: 0, text: "夜色。" }, { role: 1, text: "走！" }], seed: 42, outputPrefix: "p" });
    expect(samplerNode).toBe("l0,l1");
    expect(wf.l0).toMatchObject({ class_type: "MingTTS", inputs: { text: "夜色。", voice: ["rv0", 0], task: "speak", seed: 42, model: ["m", 0] } });
    expect(wf.l1.inputs).toMatchObject({ voice: ["rv1", 0], seed: 43 });
    expect(wf.d1).toMatchObject({ class_type: "VAEDecodeAudio", inputs: { samples: ["l1", 0], vae: ["v", 0] } });
  });

  it("saves each line on its own, for the platform to level, pace and join", () => {
    const { workflow: wf } = buildDialogueMing({ roles, lines: [{ role: 0, text: "一" }, { role: 1, text: "二" }, { role: 0, text: "三" }], seed: 1, outputPrefix: "h3v/jb_3" });
    expect(wf.s0).toMatchObject({ class_type: "SaveAudio", inputs: { audio: ["d0", 0], filename_prefix: "h3v/jb_3_L0" } });
    expect(wf.s2.inputs).toMatchObject({ audio: ["d2", 0], filename_prefix: "h3v/jb_3_L2" });
    expect(Object.values(wf).some((n) => n.class_type === "AudioConcat" || n.class_type === "EmptyAudio")).toBe(false);
  });

  it("delivers each line's 情绪 with the Ming control measured best for it", () => {
    const lines = [{ role: 0, text: "太好了！", emo: "高兴" as const }, { role: 0, text: "你骗我？", emo: "愤怒" as const }, { role: 1, text: "走！", emo: "悲伤" as const }];
    const { workflow: wf } = buildDialogueMing({ roles, lines, seed: 1, outputPrefix: "p" });
    expect(wf.l0.inputs).toMatchObject({ task: "instruction", "task.instruction": expect.stringContaining("开心") });
    expect(wf.l1.inputs).toMatchObject({ task: "emotion", "task.emotion": "angry" });
    expect(wf.l2.inputs).toMatchObject({ task: "dialect", "task.dialect": "Cantonese" }); // a Cantonese voice keeps its dialect
  });

  it("refuses an empty script", () => {
    expect(() => buildDialogueMing({ roles, lines: [], seed: 1, outputPrefix: "p" })).toThrow("台词");
  });
});

describe("lineTask", () => {
  it("speaks Mandarin as is, Cantonese as the dialect task, English with its language", () => {
    expect(lineTask("中文普通话")).toEqual({ task: "speak", language: "auto" });
    expect(lineTask("粤语")).toEqual({ task: "dialect", "task.dialect": "Cantonese", language: "auto" });
    expect(lineTask("English")).toEqual({ task: "speak", language: "English" });
    expect(lineTask(undefined)).toEqual({ task: "speak", language: "auto" });
  });

  it("happy and sad lines take a spoken direction (in the line's language), angry and surprised the emotion task", () => {
    expect(lineTask("中文普通话", "高兴")).toMatchObject({ task: "instruction", "task.instruction": expect.stringMatching(/^开心/), language: "auto" });
    expect(lineTask(undefined, "悲伤")).toMatchObject({ task: "instruction", "task.instruction": expect.stringMatching(/^悲伤/) });
    expect(lineTask("English", "悲伤")).toMatchObject({ task: "instruction", "task.instruction": expect.stringMatching(/^Speak sadly/), language: "English" });
    expect(lineTask("中文普通话", "愤怒")).toEqual({ task: "emotion", "task.emotion": "angry", language: "auto" });
    expect(lineTask("English", "惊讶")).toEqual({ task: "emotion", "task.emotion": "surprised", language: "English" });
  });

  it("keeps the plain clone for 中性, and for 恐惧 / 厌恶, which no Ming control carried", () => {
    for (const emo of ["中性", "恐惧", "厌恶"] as const) expect(lineTask("中文普通话", emo)).toEqual({ task: "speak", language: "auto" });
    expect(lineTask("粤语", "愤怒")).toEqual({ task: "dialect", "task.dialect": "Cantonese", language: "auto" });
  });
});
