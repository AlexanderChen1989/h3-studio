import { afterEach, describe, expect, it, vi } from "vitest";
import { setConfig } from "@/test/config";
import { useTempDataDir } from "@/test/env";
import { makeImage } from "@/test/media-fixtures";
import { dataPath } from "./files";
import * as repo from "./repo";
import { closingShot, rewriteInstruction, rewriteSegment, VideoRewriteSchema } from "./rewrite";
import { rewriteInputs } from "./rewrite-inputs";

useTempDataDir();
afterEach(() => vi.unstubAllGlobals());

function llmReturns(...contents: unknown[]) {
  const fetchMock = vi.fn();
  for (const c of contents) fetchMock.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify(c) } }] }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
/** A reference-mode answer in the H3 format (MiniMax H3 full-reference guide); override sections per test. */
function H3_REF(o: Partial<Record<string, string>> = {}) {
  return {
    subject_definitions: "<Subject 1> is the grey plush rabbit in <Picture 1>, with upright long ears and cream-white chest fur.",
    summary: "[reference generation] <Subject 1> eats a carrot.",
    retention_analysis: "<Subject 1> (appears in [Shot 1]): fully_preserved - grey plush fur, long ears and round black eyes are retained.",
    detailed_description: "A soft, warm toy-commercial look.\n[Shot 1] <Subject 1> bites a carrot and chews.",
    overall_soundscape: "Soft crunching.", non_diegetic_music: "N/A", ...o,
  };
}
function setup(mode: "text" | "ref" = "text") {
  setConfig({ models: [{ id: "m1", name: "DeepSeek-V3", provider: "DeepSeek", endpoint: "https://api.deepseek.com/v1", key: "sk-test" }], rwModel: "DeepSeek-V3", autoUseRw: true });
  const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
  const s = repo.createSegment({ videoId: v.id, mode, model: "standard", durationSec: 5 });
  repo.updateSegment(s.id, { prompt: "雨夜城市航拍，镜头缓慢下压" });
  return s;
}

describe("rewriteSegment", () => {
  it("assembles H3 sections, stores the rewrite and auto-selects it", async () => {
    const fetchMock = llmReturns({ sections: { integrated_multimodal_description: "Aerial night city in rain, camera tilts down slowly.", overall_soundscape: "Rain, distant traffic.", non_diegetic_music: "N/A" }, changes: ["补充镜头运动"], warnings: [] });
    const s = setup();
    const out = await rewriteSegment(s.id);
    expect(fetchMock).toHaveBeenCalledWith("https://api.deepseek.com/v1/chat/completions", expect.objectContaining({ method: "POST" }));
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent).toMatchObject({ model: "DeepSeek-V3", response_format: { type: "json_object" } });
    expect(out.rewrite).toMatchObject({ model: "DeepSeek-V3", use: "rw", meta: "DeepSeek-V3 · 1 处修改", inputs: rewriteInputs(out, []) });
    expect(out.rewrite!.text).toBe("integrated_multimodal_description:\n[Shot 1] Aerial night city in rain, camera tilts down slowly.\n\noverall_soundscape:\nRain, distant traffic.\n\nnon_diegetic_music:\nN/A");
  });

  it("retries once on an incomplete structure, then fails without touching the prompt", async () => {
    llmReturns({ sections: { overall_soundscape: "x" } }, { sections: { overall_soundscape: "x" } });
    const s = setup();
    await expect(rewriteSegment(s.id)).rejects.toThrow("完整的 H3 提示词结构");
    expect(repo.getSegment(s.id)).toMatchObject({ prompt: "雨夜城市航拍，镜头缓慢下压", rewrite: null });
  });

  it("requires a configured model", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "x" });
    await expect(rewriteSegment(s.id)).rejects.toThrow("模型管理");
  });
});

describe("rewriteSegment — 音色引用 (design 2026-10-25)", () => {
  const VOICED = (o: Partial<Record<string, string>> = {}) => H3_REF({
    subject_definitions: "<Subject 1> is the grey plush rabbit in <Picture 1>, with upright long ears.\n<Audio 1> is the voice-timbre reference for <Subject 1>'s voice (speaker S1). It is the voice of a very old man. <Subject 1> speaks with exactly this voice. Do not deepen, raise, age or otherwise adjust the voice to match the appearance.",
    retention_analysis: "<Subject 1> (appears in [Shot 1]): fully_preserved - grey plush fur and long ears.\n<Audio 1>: reference - vocal timbre only, including its pitch range, gender and age quality and texture, applied unchanged to <Subject 1>'s spoken lines.",
    summary: "[reference generation + audio reference] <Subject 1> eats a carrot and speaks in the voice of <Audio 1>.", ...o,
  });
  const voiced = () => {
    const s = setup("ref");
    const pack = repo.createPack();
    const r = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "兔子.png", status: "ready", file: "files/uploads/r.png", description: "灰色毛绒兔子" });
    const v = repo.updateResource(repo.createResource({ packId: pack.id, type: "voice", source: "design", name: "老爷爷", status: "ready", file: "files/uploads/v.wav" }).id, { description: "七十多岁的老爷爷，声音低沉沙哑" })!;
    repo.updateSegment(s.id, { refs: [r.id], refVoice: { [r.id]: v.id }, prompt: "@1 咬了一口胡萝卜说：“真甜。”" });
    return { s, v };
  };

  it("hands a picture's 音色 to the model as <Audio N>, with its description and the timbre-only rule", async () => {
    const f = llmReturns({ sections: VOICED(), changes: [], warnings: [] });
    const { s } = voiced();
    const out = await rewriteSegment(s.id);
    const msgs = JSON.parse(f.mock.calls[0][1].body).messages;
    const user = JSON.parse(msgs.at(-1).content);
    expect(user.referenceAudios).toEqual([{ name: "老爷爷", description: "", label: "<Audio 1>", timbreOf: "<Picture 1>", voiceDescription: "七十多岁的老爷爷，声音低沉沙哑" }]);
    expect(user.referenceAudioCount).toBe(1);
    expect(user.availableTags.audios).toEqual(["<Audio 1>"]);
    expect(msgs[0].content).toContain("voice-timbre reference for <Subject k>'s voice");
    expect(out.rewrite).toMatchObject({ inputs: repo.segmentRewriteInputs(out) });
    expect(repo.segmentRewriteChanges(out)).toEqual([]);
  });

  it("sends an answer that leaves out a 音色 back to the model; a changed 音色描述 makes the rewrite stale", async () => {
    const f = llmReturns({ sections: H3_REF(), changes: [], warnings: [] }, { sections: VOICED(), changes: [], warnings: [] });
    const { s, v } = voiced();
    const out = await rewriteSegment(s.id);
    expect(JSON.parse(JSON.parse(f.mock.calls[1][1].body).messages.at(-1).content).validationError).toContain("<Audio 1> is the voice-timbre reference");
    repo.updateResource(v.id, { description: "七十多岁的老爷爷，声音低沉" });
    expect(repo.segmentRewriteChanges(repo.getSegment(out.id)!)).toEqual(["音色"]);
  });
});

describe("rewriteSegment — 音色引用 lines and voices (2026-10-25 A/B)", () => {
  const voicedSeg = (prompt: string) => {
    const s = setup("ref");
    const pack = repo.createPack();
    const r = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "男生.png", status: "ready", file: "files/uploads/r.png", description: "肌肉青年" });
    const v = repo.updateResource(repo.createResource({ packId: pack.id, type: "voice", source: "upload", name: "学姐", status: "ready", file: "files/uploads/v.wav" }).id, { description: "高冷学姐" })!;
    repo.updateSegment(s.id, { refs: [r.id], refVoice: { [r.id]: v.id }, prompt });
    return s;
  };
  const SUNG = (line: string) => H3_REF({
    subject_definitions: "<Subject 1> is the young man in <Picture 1>, with a buzz cut.\n<Audio 1> is the voice-timbre reference for <Subject 1>'s voice (speaker S1). It is the voice of a young woman. <Subject 1> sings with exactly this voice.",
    retention_analysis: "<Subject 1> (appears in [Shot 1]): fully_preserved - buzz cut.\n<Audio 1>: reference - vocal timbre only, applied unchanged to <Subject 1>'s sung line.",
    summary: "[reference generation + audio reference] <Subject 1> sings.",
    detailed_description: `A playful look.\n[Shot 1] <Subject 1> sings in the young woman's voice of <Audio 1>: ${line}`,
  });

  it("asks for each line of a voiced person as (Sx)<d>, and sends a line without its speaker back", async () => {
    const f = llmReturns({ sections: SUNG("<d>[Chinese] 来呀～快活呀</d>"), changes: [], warnings: [] }, { sections: SUNG("(S1)<d>[Chinese] 来呀～快活呀</d>"), changes: [], warnings: [] });
    const s = voicedSeg("@1 一边扭动一边唱着：<d>[Chinese] 来呀～快活呀</d>");
    const out = await rewriteSegment(s.id);
    expect(JSON.parse(JSON.parse(f.mock.calls[1][1].body).messages.at(-1).content).validationError).toContain("(S1)<d>");
    expect(out.rewrite!.text).toContain("(S1)<d>[Chinese] 来呀～快活呀</d>");
  });

  it("moves a speaker written inside <d> out in front of it", async () => {
    llmReturns({ sections: SUNG("<d>[Chinese] (S1) 来呀～快活呀</d>"), changes: [], warnings: [] });
    const s = voicedSeg("@1 一边扭动一边唱着：<d>[Chinese] 来呀～快活呀</d>");
    expect((await rewriteSegment(s.id)).rewrite!.text).toContain("(S1)<d>[Chinese] 来呀～快活呀</d>");
  });

  it("puts back \"Do not deepen … to match the appearance\" when the model leaves it out of an on-screen 音色, once", async () => {
    llmReturns({ sections: SUNG("(S1)<d>[Chinese] 来呀～快活呀</d>"), changes: [], warnings: [] });
    const text = (await rewriteSegment(voicedSeg("@1 一边扭动一边唱着：<d>[Chinese] 来呀～快活呀</d>").id)).rewrite!.text;
    expect(text).toContain("<Subject 1> sings with exactly this voice. Do not deepen, raise, age or otherwise adjust the voice to match the appearance.");
    llmReturns({ sections: { ...SUNG("(S1)<d>[Chinese] 来呀～快活呀</d>"), subject_definitions: "<Subject 1> is the young man in <Picture 1>, with a buzz cut.\n<Audio 1> is the voice-timbre reference for <Subject 1>'s voice (speaker S1). It is the voice of a young woman. <Subject 1> sings with exactly this voice. Do not deepen, raise, age or otherwise adjust the voice to match the appearance." }, changes: [], warnings: [] });
    const again = (await rewriteSegment(voicedSeg("@1 一边扭动一边唱着：<d>[Chinese] 来呀～快活呀</d>").id)).rewrite!.text;
    expect(again.match(/Do not deepen/g)).toHaveLength(1);
  });

  it("tells the model to write only the timbre the 音色描述 gives, the delivery from the scene, and singing as singing", async () => {
    const f = llmReturns({ sections: SUNG("(S1)<d>[Chinese] 来呀～快活呀</d>"), changes: [], warnings: [] });
    await rewriteSegment(voicedSeg("@1 一边扭动一边唱着：<d>[Chinese] 来呀～快活呀</d>").id);
    const system = JSON.parse(f.mock.calls[0][1].body).messages[0].content as string;
    expect(system).toContain("不要补充 voiceDescription 里没有的");
    expect(system).toContain("(Sx)<d>");
    expect(system).toContain("keeps exactly the same timbre while singing");
  });
});

describe("rewriteSegment — 全局主体 (design v15)", () => {
  it("accepts up to 9 subjects, MiniMax H3's reference limit (design v28)", () => {
    const sj = (i: number) => ({ tag: `<Subject ${i}>`, picture: `<Picture ${i}>`, file: `${i}.png` });
    const base = { prompt: "x", mode: "reference", durationSec: 5, width: 1280, height: 720, quality: "fast" };
    expect(VideoRewriteSchema.safeParse(base).success).toBe(true);
    expect(VideoRewriteSchema.safeParse({ ...base, subjects: Array.from({ length: 9 }, (_, i) => sj(i + 1)) }).success).toBe(true);
    expect(VideoRewriteSchema.safeParse({ ...base, subjects: Array.from({ length: 10 }, (_, i) => sj(i + 1)) }).success).toBe(false);
  });
  it("passes the video's subjects as Subject 1…k from Picture 1…k, before the segment's own references", async () => {
    const six = H3_REF({ subject_definitions: "<Subject 1> is the young woman in <Picture 1>, with short black hair and a dark trench coat.\n<Subject 2> is the rainy neon street in <Picture 2>.", detailed_description: "Cinematic rainy night.\n[Shot 1] <Subject 1> stands by the traffic in <Subject 2>." });
    const fetchMock = llmReturns({ sections: six, changes: [], warnings: [] });
    const s = setup("ref");
    const pack = repo.createPack();
    const img = (name: string, prompt?: string) => repo.createResource({ packId: pack.id, type: "image", source: "upload", name, status: "ready", file: `files/uploads/${name}`, meta: prompt ? { prompt } : {} });
    const j = repo.createSubject({ videoId: s.videoId, resId: img("阿离_正面.png").id, name: "阿离" });
    repo.updateSubject(j.id, { description: "黑色齐肩短发，深色长风衣" });
    const street = img("街口.png", "雨夜霓虹街口");
    repo.updateResource(street.id, { description: "雨夜霓虹街口，湿润路面" });
    repo.updateSegment(s.id, { refs: [street.id], prompt: "@1 站在 @2 的车流旁" });
    const out = await rewriteSegment(s.id);
    const user = JSON.parse(JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content);
    expect(user.prompt).toBe("<Subject 1> 站在 <Picture 2> 的车流旁");
    expect(user.subjects).toEqual([{ tag: "<Subject 1>", picture: "<Picture 1>", file: "阿离_正面.png", description: "黑色齐肩短发，深色长风衣" }]);
    expect(user.references).toEqual([{ name: "阿离_正面.png", description: "黑色齐肩短发，深色长风衣" }, { name: "街口.png", description: "雨夜霓虹街口，湿润路面" }]);
    expect(user.availableTags.pictures).toEqual(["<Picture 1>", "<Picture 2>"]);
    expect(out.rewrite!.text).toContain("subject_definitions:\n<Subject 1> is the young woman in <Picture 1>");
  });
});

describe("rewriteSegment — 改写提示 (design v17)", () => {
  it("first notes the descriptions it generated, then lists the model's own warnings", async () => {
    const six = H3_REF({ subject_definitions: "<Subject 1> is the black umbrella in <Picture 1>.", detailed_description: "[Shot 1] <Subject 1> in the rain." });
    llmReturns({ description: "长柄黑色直伞，木质弯柄" }, { sections: six, changes: [], warnings: ["无台词、无参考音频，声音全部为原生生成。"] });
    const s = setup("ref");
    const pack = repo.createPack();
    makeImage(dataPath("files/uploads/u.png"), "640x480");
    const r = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "黑伞.png", status: "ready", file: "files/uploads/u.png" });
    repo.createSubject({ videoId: s.videoId, resId: r.id, name: "黑伞" });
    repo.updateSegment(s.id, { prompt: "黑伞在雨中" });
    const out = await rewriteSegment(s.id);
    expect(out.rewrite!.warnings).toEqual(["已为 黑伞.png 自动生成图片描述（资源与本视频），可在资源或主体中修改。", "无台词、无参考音频，声音全部为原生生成。"]);
  });
});

describe("rewriteSegment — H3 full-reference format", () => {
  const refSegment = () => {
    const s = setup("ref");
    const pack = repo.createPack();
    const r = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "生成_02.png", status: "ready", file: "files/uploads/r.png", description: "灰色毛绒拟人兔子，竖立长耳" });
    repo.createSubject({ videoId: s.videoId, resId: r.id, name: "兔子", description: "灰色毛绒拟人兔子，竖立长耳" });
    repo.updateSegment(s.id, { prompt: "@1 咬了一口胡萝卜" });
    return s;
  };
  const sentAt = (f: ReturnType<typeof llmReturns>, i: number) => JSON.parse(f.mock.calls[i][1].body).messages as { role: string; content: string }[];

  it("tells the model the H3 line formats and accepts a standard answer as is", async () => {
    const f = llmReturns({ sections: H3_REF(), changes: [], warnings: [] });
    const out = await rewriteSegment(refSegment().id);
    const system = sentAt(f, 0)[0].content;
    expect(system).toContain("<Subject N> is the");
    expect(system).toContain("fully_preserved / partially_preserved / attribute_transfer / weak_reference");
    expect(system).toContain("[reference generation]");
    expect(out.rewrite!.text).toContain("summary:\n[reference generation] <Subject 1> eats a carrot.");
    expect(out.rewrite!.text).toContain("retention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - ");
  });
  it("adds the task-type prefix to a summary that lacks it, and keeps 'no music' as a bare N/A", async () => {
    llmReturns({ sections: H3_REF({ summary: "<Subject 1> eats a carrot.", non_diegetic_music: "N/A — no music was requested." }), changes: [], warnings: [] });
    const out = await rewriteSegment(refSegment().id);
    expect(out.rewrite!.text).toContain("summary:\n[reference generation] <Subject 1> eats a carrot.");
    expect(out.rewrite!.text).toMatch(/non_diegetic_music:\nN\/A$/);
  });
  it("sends colon-style subject definitions back to the model once", async () => {
    const f = llmReturns(
      { sections: H3_REF({ subject_definitions: "<Subject 1>: the subject from <Picture 1> (生成_02.png). A rabbit character: long ears." }), changes: [], warnings: [] },
      { sections: H3_REF(), changes: [], warnings: [] },
    );
    const out = await rewriteSegment(refSegment().id);
    expect(JSON.parse(sentAt(f, 1).at(-1)!.content).validationError).toContain("<Subject N> is the");
    expect(out.rewrite!.text).toContain("<Subject 1> is the grey plush rabbit in <Picture 1>");
  });
  it("requires retention lines with a fixed marker and labels defined in subject_definitions", async () => {
    const f = llmReturns(
      { sections: H3_REF({ retention_analysis: "<Subject 1> is retained from <Picture 1> as the acting character." }), changes: [], warnings: [] },
      { sections: H3_REF({ detailed_description: "[Shot 1] <Subject 1> hands a carrot to <Subject 2>." }), changes: [], warnings: [] },
    );
    await expect(rewriteSegment(refSegment().id)).rejects.toThrow("<Subject 2> 没有在 subject_definitions 中定义");
    expect(JSON.parse(sentAt(f, 1).at(-1)!.content).validationError).toContain("fully_preserved");
  });
});

describe("rewriteSegment — describe pictures once, then rewrite from text", () => {
  const ok = (content: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
  const answer = { sections: H3_REF({ subject_definitions: "<Subject 1> is the grey plush rabbit in <Picture 1>, with long ears.\n<Subject 2> is the rainy neon street in <Picture 2>.", detailed_description: "[Shot 1] <Subject 1> stands in <Subject 2>." }), changes: [], warnings: [] };
  const setupPics = (rabbitDesc = "", subjectDesc = "") => {
    const s = setup("ref");
    const pack = repo.createPack();
    makeImage(dataPath("files/uploads/rabbit.png"), "800x600");
    makeImage(dataPath("files/uploads/street.png"), "800x600");
    const rabbit = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "生成_02.png", status: "ready", file: "files/uploads/rabbit.png", description: rabbitDesc });
    const street = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "街口.png", status: "ready", file: "files/uploads/street.png", description: "雨夜霓虹街口，湿润路面" });
    const j = repo.createSubject({ videoId: s.videoId, resId: rabbit.id, name: "兔子", description: subjectDesc });
    repo.updateSegment(s.id, { refs: [street.id], prompt: "@1 站在 @2" });
    return { s, rabbit, j };
  };
  const bodies = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => JSON.parse(c[1].body) as { messages: { content: unknown }[] });

  it("describes an undescribed picture once, saves it on the resource and the subject copy, then rewrites from text only", async () => {
    const f = vi.fn().mockResolvedValueOnce(ok({ description: "灰色毛绒拟人兔子，竖立长耳" })).mockResolvedValueOnce(ok(answer));
    vi.stubGlobal("fetch", f);
    const { s, rabbit, j } = setupPics();
    const out = await rewriteSegment(s.id);
    const [describe, rewrite] = bodies(f);
    expect(Array.isArray(describe.messages[1].content)).toBe(true); // the image goes to AI 识图
    expect(typeof rewrite.messages[1].content).toBe("string"); // the rewrite gets text only
    expect(JSON.parse(rewrite.messages[1].content as string).references).toEqual([
      { name: "生成_02.png", description: "灰色毛绒拟人兔子，竖立长耳" }, { name: "街口.png", description: "雨夜霓虹街口，湿润路面" },
    ]);
    expect(repo.getResource(rabbit.id)!.description).toBe("灰色毛绒拟人兔子，竖立长耳");
    expect(repo.getSubject(j.id)!.description).toBe("灰色毛绒拟人兔子，竖立长耳");
    expect(out.rewrite!.warnings[0]).toBe("已为 生成_02.png 自动生成图片描述（资源与本视频），可在资源或主体中修改。");
  });
  it("copies an existing resource description into an empty subject copy without asking the vision model", async () => {
    const f = vi.fn().mockResolvedValueOnce(ok(answer));
    vi.stubGlobal("fetch", f);
    const { s, j } = setupPics("资源里的兔子描述");
    await rewriteSegment(s.id);
    expect(f).toHaveBeenCalledTimes(1);
    expect(repo.getSubject(j.id)!.description).toBe("资源里的兔子描述");
  });
  it("keeps this video's own subject description as it is", async () => {
    const f = vi.fn().mockResolvedValueOnce(ok(answer));
    vi.stubGlobal("fetch", f);
    const { s, j } = setupPics("", "本视频：红色背带裤");
    await rewriteSegment(s.id);
    expect(f).toHaveBeenCalledTimes(1);
    expect(repo.getSubject(j.id)!.description).toBe("本视频：红色背带裤");
  });
  it("rewrites by file name with a warning when the picture cannot be described", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response("image input is not supported", { status: 400 })).mockResolvedValueOnce(ok(answer));
    vi.stubGlobal("fetch", f);
    const { s, rabbit } = setupPics();
    const out = await rewriteSegment(s.id);
    expect(f).toHaveBeenCalledTimes(2);
    expect(repo.getResource(rabbit.id)!.description).toBe("");
    expect(out.rewrite!.warnings[0]).toBe("生成_02.png 自动识图失败（DeepSeek-V3 识图失败：改写模型返回 400：image input is not supported），只按文件名改写；可手动补充描述或换用支持识图的模型。");
  });
});

describe("复制改写指令 (design v21)", () => {
  it("builds a self-contained plain-text instruction for any LLM, without calling a model", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const s = setup("ref");
    setConfig({ models: [], rwModel: "" }); // works without any configured model
    const pack = repo.createPack();
    const rabbit = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "生成_02.png", status: "ready", file: "files/uploads/r.png", description: "灰色毛绒拟人兔子" });
    const street = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "街口.png", status: "ready", file: "files/uploads/s.png" });
    repo.createSubject({ videoId: s.videoId, resId: rabbit.id, name: "兔子", description: "灰色毛绒拟人兔子" });
    repo.updateSegment(s.id, { refs: [street.id], prompt: "@1 站在 @2 旁" });
    const text = await rewriteInstruction(s.id);
    expect(f).not.toHaveBeenCalled();
    expect(text).toContain("你是 MiniMax H3 视频提示词编辑");
    expect(text).toContain("<Subject N> is the");
    expect(text).not.toContain("只返回 JSON");
    expect(text).toContain("subject_definitions, summary, retention_analysis, detailed_description, overall_soundscape, non_diegetic_music");
    expect(text).toContain("不要输出 JSON");
    expect(text).toContain('"prompt": "<Subject 1> 站在 <Picture 2> 旁"');
    expect(text).toContain("<Picture 2>（街口.png）");
    expect(repo.getResource(street.id)!.description).toBe(""); // nothing is described or saved
  });
});

describe("rewriteSegment — 衔接前一片段 (Motion)", () => {
  const PREV = "integrated_multimodal_description:\n[Shot 1] A red paper boat drifts down a rainy gutter.\n[Shot 2] At 00:03.000 The boat slips under a stone bridge, low angle.\n\noverall_soundscape:\nSteady rain.\n\nnon_diegetic_music:\nN/A";
  const T2V = (body: string) => ({ sections: { integrated_multimodal_description: body, overall_soundscape: "Rain.", non_diegetic_music: "N/A" }, changes: [], warnings: [] });
  /** Segment 1 has a take (its sent prompt is what gets pinned); segment 2 connects to it. */
  function chain(mode: "text" | "ref" | "frames" = "text") {
    const a = setup();
    const take = repo.createTake({ segmentId: a.id, jobId: "jb_a", file: "files/segments/a.mp4", thumb: null, prompt: "纸船", sentPrompt: PREV, mode: "text", model: "turbo", durationSec: 5, genRatio: null, genRes: null, genDims: null, genSig: null, seed: 1, createdAt: 1 });
    repo.pickTake(a.id, take.id);
    const b = repo.createSegment({ videoId: a.videoId, mode, model: "standard", durationSec: 5 });
    return repo.updateSegment(b.id, { prompt: "纸船漂进水洼", motion: true })!;
  }
  const payload = (f: ReturnType<typeof vi.fn>, call = 0) => JSON.parse(JSON.parse(f.mock.calls[call][1].body).messages[1].content);

  it("takes the previous take's closing shot", () => {
    expect(closingShot(PREV)).toBe("[Shot 2] At 00:03.000 The boat slips under a stone bridge, low angle.");
    expect(closingShot("A boat in the rain.")).toBe("A boat in the rain.");
  });

  it("tells the model the segment continues that shot: pinned head, earliest cut, and the rule to hold the framing first", async () => {
    const f = llmReturns(T2V("[Shot 1] The same low angle keeps following the boat as it rocks.\n[Shot 2] At 00:03.200 The boat drifts into a puddle."));
    const b = chain();
    const out = await rewriteSegment(b.id);
    // The whole previous description keeps looks consistent (the red boat is only described in its first shot).
    expect(payload(f).continuation).toEqual({
      previousPrompt: "[Shot 1] A red paper boat drifts down a rainy gutter.\n[Shot 2] At 00:03.000 The boat slips under a stone bridge, low angle.",
      previousEnding: "[Shot 2] At 00:03.000 The boat slips under a stone bridge, low angle.", pinnedSeconds: 0.92, holdUntil: 2.92,
    });
    const system = JSON.parse(f.mock.calls[0][1].body).messages[0].content as string;
    expect(system).toContain("continuation");
    expect(system).toContain("video continuation");
    expect(out.rewrite!.inputs).toBe(repo.segmentRewriteInputs(out));
    expect(JSON.parse(out.rewrite!.inputs!)).toMatchObject({ cont: true });
  });

  it("asks again when the first cut comes before the hold ends; shot times may run to the duration plus the head", async () => {
    const f = llmReturns(
      T2V("[Shot 1] The boat rocks.\n[Shot 2] At 00:01.500 A puddle."),
      T2V("[Shot 1] The boat rocks.\n[Shot 2] At 00:05.500 A puddle."),
    );
    const out = await rewriteSegment(chain().id);
    const retry = JSON.parse(JSON.parse(f.mock.calls[1][1].body).messages[2].content);
    expect(retry.validationError).toContain("2.92");
    expect(out.rewrite!.text).toContain("At 00:05.500");
  });

  it("引用: the task type gains video continuation", async () => {
    llmReturns({ sections: H3_REF(), changes: [], warnings: [] });
    const b = chain("ref");
    const pack = repo.createPack();
    const r = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "兔.png", status: "ready", file: "files/uploads/r.png", description: "灰兔" });
    repo.updateSegment(b.id, { refs: [r.id], prompt: "@1 吃胡萝卜" });
    const out = await rewriteSegment(b.id);
    expect(out.rewrite!.text).toContain("summary:\n[video continuation + reference generation] <Subject 1> eats a carrot.");
  });

  it("首尾帧: the pinned head replaces the first frame, so only the last frame is a picture", async () => {
    const f = llmReturns(T2V("[Shot 1] The boat rocks.\n[Shot 2] At 00:03.000 It reaches the puddle in <Picture 1>."));
    const b = chain("frames");
    const pack = repo.createPack();
    makeImage(dataPath("files/uploads/first.png"), "64x64");
    makeImage(dataPath("files/uploads/last.png"), "64x64");
    const first = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "首.png", status: "ready", file: "files/uploads/first.png", description: "x" });
    const last = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "尾.png", status: "ready", file: "files/uploads/last.png", description: "y" });
    repo.updateSegment(b.id, { firstRes: first.id, lastRes: last.id });
    const out = await rewriteSegment(b.id);
    expect(payload(f)).toMatchObject({ mode: "keyframes", firstFrame: "", lastFrame: "尾.png", availableTags: { pictures: ["<Picture 1>"] } });
    expect(out.rewrite!.text.startsWith("The target video's final frame matches <Picture 1>.")).toBe(true);
  });

  it("the first segment and a segment with Motion off are written as before; 复制改写指令 carries the continuation too", async () => {
    const f = llmReturns(T2V("[Shot 1] Boat."), T2V("[Shot 1] Boat."));
    const b = chain();
    const a = repo.listSegmentsForVideo(b.videoId)[0];
    await rewriteSegment(a.id);
    expect(payload(f, 0).continuation).toBeUndefined();
    repo.updateSegment(b.id, { motion: false });
    await rewriteSegment(b.id);
    expect(payload(f, 1).continuation).toBeUndefined();
    repo.updateSegment(b.id, { motion: true });
    expect(await rewriteInstruction(b.id)).toContain('"previousEnding": "[Shot 2] At 00:03.000 The boat slips under a stone bridge, low angle."');
  });
});
