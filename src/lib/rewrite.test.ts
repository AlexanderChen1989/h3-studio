import { afterEach, describe, expect, it, vi } from "vitest";
import { setConfig } from "@/test/config";
import { useTempDataDir } from "@/test/env";
import { makeImage } from "@/test/media-fixtures";
import { dataPath } from "./files";
import * as repo from "./repo";
import { closingShot, rewriteInstruction, rewriteSegment, VideoRewriteSchema } from "./rewrite";
import { rewriteInputs } from "./rewrite-inputs";
import { lipSyncPrompt, nativeVoicePrompt, stripDialogue } from "./dialogue";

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
  const s = repo.createSegment({ videoId: v.id, mode, model: "turbo", durationSec: 5 });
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
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "turbo", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "x" });
    await expect(rewriteSegment(s.id)).rejects.toThrow("模型管理");
  });
});

describe("rewriteSegment — 对白 · TTS (design 2026-10-24)", () => {
  const S4 = "阿离奔入巷口，镜头跟随，水花四溅。阿离喘着气说：“别回头，他们已经跟上来了。”远处传来追兵的喊声：“站住！”";
  const answer = { sections: { integrated_multimodal_description: "Rainy alley, Ali runs. (S1)<d>[Chinese] 别回头，他们已经跟上来了。</d> (S2)<d>[Chinese] 站住！</d> Lips follow the dubbing.", overall_soundscape: "Rain.", non_diegetic_music: "N/A" }, changes: [], warnings: [] };

  it("takes the quoted lines into the segment's 对白, binds roles named like a 音色, and rewrites the picture with the lines as <d>", async () => {
    const fetchMock = llmReturns(answer);
    const s = setup();
    const p = repo.createPack();
    const voice = repo.createResource({ packId: p.id, type: "voice", source: "upload", name: "阿离 · 清冷女声", status: "ready", meta: { text: "x", lang: "中文普通话" } });
    repo.updateSegment(s.id, { prompt: S4 });
    const out = await rewriteSegment(s.id, undefined, { extractDialogue: true });
    expect(out.dlg.map((l) => [l.who, l.text])).toEqual([["阿离", "别回头，他们已经跟上来了。"], ["追兵", "站住！"]]);
    expect(repo.getVideo(s.videoId)!.voiceBind).toEqual({ 阿离: voice.id });
    const sent = JSON.parse(JSON.parse(fetchMock.mock.calls[0][1].body).messages.at(-1).content);
    expect(sent.prompt).toBe(lipSyncPrompt(stripDialogue(S4), out.dlg, () => "中文普通话"));
    expect(out.prompt).toBe(S4); // the original prompt stays as written
    expect(out.rewrite).toMatchObject({ use: "rw", inputs: rewriteInputs(out, []) });
  });

  it("视频原生语音: H3 voices the lines — no 音色 bound, no 情绪 asked, the words kept as <d>", async () => {
    const fetchMock = llmReturns(answer);
    const s = setup();
    const p = repo.createPack();
    repo.createResource({ packId: p.id, type: "voice", source: "upload", name: "阿离 · 清冷女声", status: "ready", meta: { text: "x", lang: "中文普通话" } });
    repo.updateSegment(s.id, { prompt: S4, voiceSrc: "native" });
    const out = await rewriteSegment(s.id, undefined, { extractDialogue: true });
    expect(out.dlg.map((l) => l.text)).toEqual(["别回头，他们已经跟上来了。", "站住！"]);
    expect(repo.getVideo(s.videoId)!.voiceBind).toEqual({});
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const sent = JSON.parse(body.messages.at(-1).content);
    expect(sent.prompt).toBe(nativeVoicePrompt(stripDialogue(S4), out.dlg, () => undefined));
    expect(sent.dialogueLines).toEqual([]);
    expect(out.rewrite).toMatchObject({ inputs: rewriteInputs(out, []) });
  });

  it("rewrites the prompt as written with the switch off, or when it has no quoted lines", async () => {
    const fetchMock = llmReturns({ ...answer, sections: { ...answer.sections, integrated_multimodal_description: "Aerial night city." } });
    const s = setup();
    const out = await rewriteSegment(s.id, undefined, { extractDialogue: true });
    expect(out.dlg).toEqual([]);
    expect(JSON.parse(JSON.parse(fetchMock.mock.calls[0][1].body).messages.at(-1).content).prompt).toBe("雨夜城市航拍，镜头缓慢下压");
  });
});

describe("rewriteSegment — 对白情绪与语速 (2026-10-24)", () => {
  const S4 = "阿离奔入巷口，镜头跟随，水花四溅。阿离喘着气说：“别回头，他们已经跟上来了。”远处传来追兵的喊声：“站住！”";
  const sections = { integrated_multimodal_description: "Rainy alley, Ali runs, glancing back in fear. (S1)<d>[Chinese] 别回头，他们已经跟上来了。</d> (S2)<d>[Chinese] 站住！</d>", overall_soundscape: "Rain.", non_diegetic_music: "N/A" };
  const withLines = () => {
    const s = setup();
    // lines from an earlier extraction: the second one's 情绪 was set in the 对白 panel
    repo.updateSegment(s.id, { prompt: S4, dlg: [{ id: "dl_a", who: "阿离", text: "别回头，他们已经跟上来了。" }, { id: "dl_b", who: "追兵", text: "站住！", emo: "愤怒", pace: "正常", by: "user" }] });
    return s;
  };

  it("asks for each line's 情绪 and 语速 with the lines' ids, and keeps the ones set in the panel", async () => {
    const fetchMock = llmReturns({ sections, changes: [], warnings: [], dialogue: [{ id: "dl_a", emotion: "恐惧", pace: "快" }, { id: "dl_b", emotion: "高兴", pace: "慢" }] });
    const s = withLines();
    const out = await rewriteSegment(s.id, undefined, { extractDialogue: true });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.messages[0].content).toContain("中性/高兴/悲伤/愤怒/惊讶/恐惧/厌恶");
    expect(JSON.parse(body.messages.at(-1).content).dialogueLines).toEqual([
      { id: "dl_a", who: "阿离", text: "别回头，他们已经跟上来了。" },
      { id: "dl_b", who: "追兵", text: "站住！", emotion: "愤怒", pace: "正常", fixed: true },
    ]);
    expect(out.dlg).toEqual([
      { id: "dl_a", who: "阿离", text: "别回头，他们已经跟上来了。", emo: "恐惧", pace: "快", by: "ai" },
      { id: "dl_b", who: "追兵", text: "站住！", emo: "愤怒", pace: "正常", by: "user" },
    ]);
  });

  it("ignores a 情绪 or 语速 outside the lists, and lines it does not know", async () => {
    llmReturns({ sections, changes: [], warnings: [], dialogue: [{ id: "dl_a", emotion: "狂喜", pace: "很快" }, { id: "dl_zz", emotion: "悲伤" }] });
    const s = withLines();
    const out = await rewriteSegment(s.id, undefined, { extractDialogue: true });
    expect(out.dlg[0]).toEqual({ id: "dl_a", who: "阿离", text: "别回头，他们已经跟上来了。" });
  });

  it("does not ask without 对白", async () => {
    const fetchMock = llmReturns({ sections: { ...sections, integrated_multimodal_description: "Aerial night city." }, changes: [], warnings: [] });
    const s = setup();
    await rewriteSegment(s.id, undefined, { extractDialogue: true });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.messages[0].content).not.toContain("dialogueLines");
    expect(JSON.parse(body.messages.at(-1).content).dialogueLines).toEqual([]);
  });

  it("re-extracting keeps a line's id, 情绪 and 语速 while its words and speaker stay the same", async () => {
    llmReturns({ sections, changes: [], warnings: [] });
    const s = withLines();
    repo.updateSegment(s.id, { prompt: S4.replace("站住！", "站住！别跑！") });
    const out = await rewriteSegment(s.id, undefined, { extractDialogue: true }).catch(() => repo.getSegment(s.id)!);
    expect(out.dlg[0]).toMatchObject({ id: "dl_a", who: "阿离" });
    expect(out.dlg[1]).toMatchObject({ who: "追兵", text: "站住！别跑！" });
    expect(out.dlg[1].id).not.toBe("dl_b");
    expect(out.dlg[1].emo).toBeUndefined();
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
    const b = repo.createSegment({ videoId: a.videoId, mode, model: "turbo", durationSec: 5 });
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
