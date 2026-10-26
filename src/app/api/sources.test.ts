import path from "node:path";
import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { makeAudio, makeImage } from "@/test/media-fixtures";
import { call, uploadFixture } from "@/test/routes";
import * as packRes from "./packs/[id]/resources/route";
import * as packs from "./packs/route";
import * as packVoices from "./packs/[id]/voices/route";

const dir = useTempDataDir();
const newPack = async () => (await call(packs.POST, { body: {} })).body.pack.id as string;

describe("手机录制 / 手机拍摄 sources (mobile round 3)", () => {
  it("a phone photo is 手机拍摄; a plain upload stays 上传", async () => {
    const id = await newPack();
    const up = async (n: string) => uploadFixture(makeImage(path.join(dir(), n), "64x64"), n);
    const r = await call(packRes.POST, { params: { id }, body: { uploads: [{ ...(await up("cam.png")), source: "camera" }, await up("lib.png")] } });
    expect(r.status).toBe(200);
    expect(r.body.resources.map((x: { source: string }) => x.source)).toEqual(["camera", "upload"]);
  });

  it("a recording made on the page is 手机录制; a picked file stays 上传", async () => {
    const id = await newPack();
    const voice = async (n: string, extra: object) =>
      call(packVoices.POST, { params: { id }, body: { ...(await uploadFixture(makeAudio(path.join(dir(), n), 3), n)), name: n, desc: "低沉男声", ...extra } });
    expect((await voice("rec.wav", { source: "record" })).body.resource.source).toBe("record");
    expect((await voice("file.wav", {})).body.resource.source).toBe("upload");
  });

  it("the client cannot claim a server-side source", async () => {
    const id = await newPack();
    const up = await uploadFixture(makeImage(path.join(dir(), "x.png"), "64x64"), "x.png");
    expect((await call(packRes.POST, { params: { id }, body: { uploads: [{ ...up, source: "comfy" }] } })).status).toBe(400);
  });
});
