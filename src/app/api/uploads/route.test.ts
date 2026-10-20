import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { testCookie } from "@/test/routes";
import { dataPath } from "@/lib/files";
import { POST } from "./route";

useTempDataDir();
const up = (filename: string, body: BodyInit) => POST(new Request(`http://x/api/uploads?filename=${encodeURIComponent(filename)}`, { method: "POST", body, headers: { cookie: testCookie() }, duplex: "half" } as RequestInit));

describe("POST /api/uploads", () => {
  it("stages a Chinese-named upload under an ASCII id", async () => {
    const res = await up("阿离 正面.PNG", new Blob(["img"]));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ kind: "image", filename: "阿离 正面.PNG" });
    expect(body.uploadId).toMatch(/^up_[0-9a-f]{10}\.png$/);
    expect(fs.readFileSync(dataPath(`tmp/${body.uploadId}`), "utf8")).toBe("img");
  });
  it("rejects unsupported types with a readable message", async () => {
    const res = await up("photo.heic", new Blob(["x"]));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/不支持/);
  });
});
