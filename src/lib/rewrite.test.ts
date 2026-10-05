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
  const v = repo.createVideo({ name: "v", ratio: "16:9", res: "768P" });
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
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "768P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "turbo", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "x" });
    await expect(rewriteSegment(s.id)).rejects.toThrow("模型管理");
  });
});
