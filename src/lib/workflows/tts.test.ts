import { describe, expect, it } from "vitest";
import { buildDialogueTts, ttsLanguage } from "./tts";

describe("buildDialogueTts", () => {
  it("maps lines to speaker slots with reference audio/text", () => {
    const { workflow: wf, samplerNode } = buildDialogueTts({
      roles: [{ refAudio: "h3v_jb_v0.wav", refText: "夜色压低了城市" }, { refAudio: "h3v_jb_v1.wav", refText: "别回头" }],
      lines: [{ role: 0, text: "夜色。" }, { role: 1, text: "走！" }], language: "zh", seed: 42, outputPrefix: "h3v/jb_3",
    });
    expect(samplerNode).toBe("tts");
    expect(wf.tts.class_type).toBe("FishS2MultiSpeakerTTS");
    expect(wf.tts.inputs).toMatchObject({ text: "[speaker_1]: 夜色。\n[speaker_2]: 走！", num_speakers: "2", language: "zh", "num_speakers.speaker_2_ref_text": "别回头" });
    expect(wf.tts.inputs["num_speakers.speaker_1_audio"]).toEqual(["ref1", 0]);
    expect(wf.save.inputs).toMatchObject({ audio: ["tts", 0], filename_prefix: "h3v/jb_3" });
  });
  it("duplicates a single voice into speaker_2", () => {
    const { workflow: wf } = buildDialogueTts({ roles: [{ refAudio: "a.wav", refText: "t" }], lines: [{ role: 0, text: "独白" }], language: "auto", seed: 1, outputPrefix: "p" });
    expect(wf.tts.inputs.num_speakers).toBe("2");
    expect(wf.ref2.inputs.audio).toBe("a.wav");
  });
  it("maps languages", () => {
    expect(ttsLanguage("中文普通话")).toBe("zh");
    expect(ttsLanguage("English")).toBe("en");
    expect(ttsLanguage("中文 · 川渝口音")).toBe("zh");
    expect(ttsLanguage("日本語")).toBe("auto");
  });
});
