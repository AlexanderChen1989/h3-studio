import { afterEach, describe, expect, it, vi } from "vitest";
import { useTempDataDir } from "@/test/env";
import { makeImage } from "@/test/media-fixtures";
import { describeSubject } from "./describe-subject";
import { dataPath } from "./files";
import * as repo from "./repo";

useTempDataDir();
afterEach(() => vi.unstubAllGlobals());

function setup() {
  repo.saveSettings({ ...repo.getSettings(), models: [{ id: "m1", name: "Qwen-VL", provider: "DashScope", endpoint: "https://llm.example/v1", key: "sk-test" }], rwModel: "Qwen-VL" });
  const pack = repo.createPack();
  makeImage(dataPath("files/uploads/a.png"), "1600x900");
  const r = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "阿离_正面.png", status: "ready", file: "files/uploads/a.png", width: 1600, height: 900 });
  const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
  return repo.createSubject({ videoId: v.id, resId: r.id, name: "阿离" });
}

describe("AI 识图生成描述 (design v15)", () => {
  it("sends the subject image (JPEG, ≤ 768 px) to the rewrite model and saves its identity notes", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify({ description: "年轻女性，黑色齐肩短发，深色长风衣。" }) } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const j = setup();
    const out = await describeSubject(j.id);
    expect(out).toMatchObject({ id: j.id, description: "年轻女性，黑色齐肩短发，深色长风衣。" });
    expect(repo.getSubject(j.id)!.description).toBe("年轻女性，黑色齐肩短发，深色长风衣。");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.model).toBe("Qwen-VL");
    const parts = body.messages[1].content as { type: string; text?: string; image_url?: { url: string } }[];
    expect(parts[0].text).toContain("阿离");
    const url = parts.find((p) => p.type === "image_url")!.image_url!.url;
    expect(url).toMatch(/^data:image\/jpeg;base64,/);
    const jpeg = Buffer.from(url.split(",")[1], "base64");
    expect(jpeg.subarray(0, 2).toString("hex")).toBe("ffd8");
  });
  it("reports a model that cannot read images and keeps the old notes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("image input is not supported", { status: 400 })));
    const j = setup();
    repo.updateSubject(j.id, { description: "旧描述" });
    await expect(describeSubject(j.id)).rejects.toThrow("Qwen-VL 识图失败");
    expect(repo.getSubject(j.id)!.description).toBe("旧描述");
  });
});
