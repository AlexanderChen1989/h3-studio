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

  it("joins the lines in order with a short silence and saves one file", () => {
    const { workflow: wf } = buildDialogueMing({ roles, lines: [{ role: 0, text: "一" }, { role: 1, text: "二" }, { role: 0, text: "三" }], seed: 1, outputPrefix: "h3v/jb_3" });
    expect(wf.gap).toMatchObject({ class_type: "EmptyAudio", inputs: { duration: 0.25, sample_rate: 44100, channels: 1 } });
    expect(wf.g1.inputs).toMatchObject({ audio1: ["d0", 0], audio2: ["gap", 0], direction: "after" });
    expect(wf.c1.inputs).toMatchObject({ audio1: ["g1", 0], audio2: ["d1", 0] });
    expect(wf.c2.inputs).toMatchObject({ audio1: ["g2", 0], audio2: ["d2", 0] });
    expect(wf.save.inputs).toMatchObject({ audio: ["c2", 0], filename_prefix: "h3v/jb_3" });
  });

  it("saves a single line as it is", () => {
    const { workflow: wf } = buildDialogueMing({ roles, lines: [{ role: 0, text: "独白" }], seed: 1, outputPrefix: "p" });
    expect(wf.save.inputs.audio).toEqual(["d0", 0]);
    expect(wf.gap).toBeUndefined();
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
});
