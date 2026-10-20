import { afterEach, describe, expect, it, vi } from "vitest";
import { setConfig } from "@/test/config";
import { useTempDataDir } from "@/test/env";
import { makeImage } from "@/test/media-fixtures";
import { describeResource, describeSubject } from "./describe-subject";
import { dataPath } from "./files";
import * as repo from "./repo";

useTempDataDir();
afterEach(() => vi.unstubAllGlobals());

function setup() {
  setConfig({ models: [{ id: "m1", name: "Qwen-VL", provider: "DashScope", endpoint: "https://llm.example/v1", key: "sk-test" }], rwModel: "Qwen-VL" });
  const pack = repo.createPack();
  makeImage(dataPath("files/uploads/a.png"), "1600x900");
  const r = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "阿离_正面.png", status: "ready", file: "files/uploads/a.png", width: 1600, height: 900 });
  const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
  return { r, j: repo.createSubject({ videoId: v.id, resId: r.id, name: "阿离", description: "" }) };
}
const llm = (description: string) => {
  const f = vi.fn().mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify({ description }) } }] }));
  vi.stubGlobal("fetch", f);
  return f;
};
const sent = (f: ReturnType<typeof vi.fn>) => JSON.parse(f.mock.calls[0][1].body) as { model: string; messages: { content: string | { type: string; text?: string; image_url?: { url: string } }[] }[] };

describe("AI 识图描述 (design v15 / v16)", () => {
  it("describes an image resource from the picture (JPEG, ≤ 768 px) and saves it on the resource", async () => {
    const f = llm("年轻女性，黑色齐肩短发，深色长风衣。");
    const { r } = setup();
    expect(await describeResource(r.id)).toMatchObject({ id: r.id, description: "年轻女性，黑色齐肩短发，深色长风衣。" });
    const body = sent(f);
    expect(body.model).toBe("Qwen-VL");
    const parts = body.messages[1].content as { type: string; text?: string; image_url?: { url: string } }[];
    expect(JSON.parse(parts[0].text!)).toMatchObject({ file: "阿离_正面.png", requirements: "" });
    const url = parts.find((p) => p.type === "image_url")!.image_url!.url;
    expect(url).toMatch(/^data:image\/jpeg;base64,/);
    expect(Buffer.from(url.split(",")[1], "base64").subarray(0, 2).toString("hex")).toBe("ffd8");
  });
  it("uses the text already in the box as requirements (AI 参考输入重新描述)", async () => {
    const f = llm("红色风衣，黑色短发。");
    const { r } = setup();
    await describeResource(r.id, "强调红色风衣");
    expect(JSON.parse((sent(f).messages[1].content as { text?: string }[])[0].text!).requirements).toBe("强调红色风衣");
  });
  it("a subject's description is this video's own: regenerating it leaves the resource alone", async () => {
    llm("红色风衣，黑色短发。");
    const { r, j } = setup();
    repo.updateResource(r.id, { description: "资源描述" });
    expect(await describeSubject(j.id, "改成红色风衣")).toMatchObject({ description: "红色风衣，黑色短发。" });
    expect(repo.getResource(r.id)!.description).toBe("资源描述");
  });
  it("writes the description as one phrase without colons (H3 subject definitions are 'X is the … with …')", async () => {
    const f = llm("灰色拟人兔子角色：两只直立长耳，内侧浅粉色：圆脸黑眼睛");
    const { r } = setup();
    expect((await describeResource(r.id)).description).toBe("灰色拟人兔子角色，两只直立长耳，内侧浅粉色，圆脸黑眼睛");
    expect((sent(f).messages[0].content as string)).toContain("不要用冒号");
    expect((sent(f).messages[0].content as string)).toContain("场景或环境");
  });
  it("reports a model that cannot read images and keeps the old text", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("image input is not supported", { status: 400 })));
    const { r } = setup();
    repo.updateResource(r.id, { description: "旧描述" });
    await expect(describeResource(r.id)).rejects.toThrow("Qwen-VL 识图失败");
    expect(repo.getResource(r.id)!.description).toBe("旧描述");
  });
});
