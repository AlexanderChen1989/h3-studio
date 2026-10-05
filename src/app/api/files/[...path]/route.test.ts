import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { dataPath } from "@/lib/files";
import { useTempDataDir } from "@/test/env";
import { GET } from "./route";

useTempDataDir();
const get = (parts: string[]) => GET(new Request("http://x/api/files"), { params: Promise.resolve({ path: parts }) });

describe("GET /api/files", () => {
  it("serves files under the allowed roots", async () => {
    fs.mkdirSync(dataPath("files"), { recursive: true });
    fs.writeFileSync(dataPath("files/a.png"), "img");
    expect((await get(["files", "a.png"])).status).toBe(200);
  });
  it("I5: refuses decoded traversal segments that escape the allowed roots", async () => {
    fs.writeFileSync(dataPath("app.sqlite"), "db");
    fs.mkdirSync(dataPath("tmp"), { recursive: true });
    fs.writeFileSync(dataPath("tmp/up_x.png"), "x");
    expect((await get(["files", "../app.sqlite"])).status).toBe(403);
    expect((await get(["thumbs", "..", "app.sqlite"])).status).toBe(403);
    expect((await get(["exports", "../tmp/up_x.png"])).status).toBe(403);
    expect((await get(["app.sqlite"])).status).toBe(403);
  });
});
