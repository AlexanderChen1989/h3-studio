import { afterEach, describe, expect, it, vi } from "vitest";
import { useTempDataDir } from "@/test/env";
import * as repo from "./repo";
import { rewriteSegment } from "./rewrite";

useTempDataDir();
afterEach(() => vi.unstubAllGlobals());

function llmReturns(...contents: unknown[]) {
  const fetchMock = vi.fn();
  for (const c of contents) fetchMock.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify(c) } }] }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
function setup(mode: "text" | "ref" = "text") {
  repo.saveSettings({ ...repo.getSettings(), models: [{ id: "m1", name: "DeepSeek-V3", provider: "DeepSeek", endpoint: "https://api.deepseek.com/v1", key: "sk-test" }], rwModel: "DeepSeek-V3", autoUseRw: true });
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
    expect(out.rewrite).toMatchObject({ model: "DeepSeek-V3", use: "rw", meta: "DeepSeek-V3 · 1 处修改" });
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

describe("rewriteSegment — 全局主体 (design v15)", () => {
  it("passes ticked subjects as Subject 1…k from Picture 1…k, before the segment's own references", async () => {
    const six = { subject_definitions: "<Subject 1>: the subject from <Picture 1> (阿离_正面.png).", summary: "s", retention_analysis: "r", detailed_description: "<Subject 1> stands by the traffic in <Picture 2>.", overall_soundscape: "Rain.", non_diegetic_music: "N/A" };
    const fetchMock = llmReturns({ sections: six, changes: [], warnings: [] });
    const s = setup("ref");
    const pack = repo.createPack();
    const img = (name: string, prompt?: string) => repo.createResource({ packId: pack.id, type: "image", source: "upload", name, status: "ready", file: `files/uploads/${name}`, meta: prompt ? { prompt } : {} });
    const j = repo.createSubject({ videoId: s.videoId, resId: img("阿离_正面.png").id, name: "阿离" });
    repo.updateSubject(j.id, { description: "黑色齐肩短发，深色长风衣" });
    const street = img("街口.png", "雨夜霓虹街口");
    repo.updateResource(street.id, { description: "雨夜霓虹街口，湿润路面" });
    repo.updateSegment(s.id, { subj: [j.id], refs: [street.id], prompt: "#1 站在 @1 的车流旁" });
    const out = await rewriteSegment(s.id);
    const user = JSON.parse(JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content);
    expect(user.prompt).toBe("<Subject 1> 站在 <Picture 2> 的车流旁");
    expect(user.subjects).toEqual([{ tag: "<Subject 1>", picture: "<Picture 1>", file: "阿离_正面.png", description: "黑色齐肩短发，深色长风衣" }]);
    expect(user.references).toEqual([{ name: "阿离_正面.png", description: "黑色齐肩短发，深色长风衣" }, { name: "街口.png", description: "雨夜霓虹街口，湿润路面" }]);
    expect(user.availableTags.pictures).toEqual(["<Picture 1>", "<Picture 2>"]);
    expect(out.rewrite!.text).toContain("subject_definitions:\n<Subject 1>: the subject from <Picture 1>");
  });
});

describe("rewriteSegment — 改写提示 (design v17)", () => {
  it("warns first about ticked subjects without a description, then lists the model's own warnings", async () => {
    const six = { subject_definitions: "<Subject 1>: the subject from <Picture 1> (黑伞.png).", summary: "s", retention_analysis: "r", detailed_description: "<Subject 1> in the rain.", overall_soundscape: "Rain.", non_diegetic_music: "N/A" };
    llmReturns({ sections: six, changes: [], warnings: ["无台词、无参考音频，声音全部为原生生成。"] });
    const s = setup("ref");
    const pack = repo.createPack();
    const r = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "黑伞.png", status: "ready", file: "files/uploads/u.png" });
    const j = repo.createSubject({ videoId: s.videoId, resId: r.id, name: "黑伞" });
    repo.updateSegment(s.id, { subj: [j.id], prompt: "黑伞在雨中" });
    const out = await rewriteSegment(s.id);
    expect(out.rewrite!.warnings).toEqual(["主体 黑伞.png 没有描述，只根据图片保留身份；建议先补充描述。", "无台词、无参考音频，声音全部为原生生成。"]);
  });
});
