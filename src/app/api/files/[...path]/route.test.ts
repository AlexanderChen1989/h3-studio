import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { dataPath } from "@/lib/files";
import { useTempDataDir } from "@/test/env";
import * as repo from "@/lib/repo";
import { testCookie, userCookie } from "@/test/routes";
import { GET } from "./route";

useTempDataDir();
const get = (parts: string[], headers: Record<string, string> = {}) => GET(new Request("http://x/api/files", { headers: { cookie: testCookie(), ...headers } }), { params: Promise.resolve({ path: parts }) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("GET /api/files", () => {
  it("answers 401 without a session", async () => {
    fs.mkdirSync(dataPath("files"), { recursive: true });
    fs.writeFileSync(dataPath("files/a.png"), "img");
    expect((await GET(new Request("http://x/api/files"), { params: Promise.resolve({ path: ["files", "a.png"] }) })).status).toBe(401);
  });
  it("asks a user who must change their password to do that first", async () => {
    fs.mkdirSync(dataPath("files"), { recursive: true });
    fs.writeFileSync(dataPath("files/a.png"), "img");
    const { user, cookie } = userCookie("su@x.cn");
    repo.updateUser(user.id, { mustChangePassword: true });
    expect((await GET(new Request("http://x/api/files", { headers: { cookie } }), { params: Promise.resolve({ path: ["files", "a.png"] }) })).status).toBe(403);
  });
  it("serves files under the allowed roots", async () => {
    fs.mkdirSync(dataPath("files"), { recursive: true });
    fs.writeFileSync(dataPath("files/a.png"), "img");
    expect((await get(["files", "a.png"])).status).toBe(200);
  });
  it("I5: refuses decoded traversal segments that escape the allowed roots", async () => {
    fs.writeFileSync(dataPath("secret.txt"), "secret"); // stands in for app.sqlite, which the session lookup opens
    fs.mkdirSync(dataPath("tmp"), { recursive: true });
    fs.writeFileSync(dataPath("tmp/up_x.png"), "x");
    expect((await get(["files", "../secret.txt"])).status).toBe(403);
    expect((await get(["thumbs", "..", "secret.txt"])).status).toBe(403);
    expect((await get(["exports", "../tmp/up_x.png"])).status).toBe(403);
    expect((await get(["secret.txt"])).status).toBe(403);
  });
  it("serves the requested byte range", async () => {
    fs.mkdirSync(dataPath("files"), { recursive: true });
    const bytes = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251));
    fs.writeFileSync(dataPath("files/v.mp4"), bytes);
    const res = await get(["files", "v.mp4"], { range: "bytes=100000-299999" });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 100000-299999/300000");
    expect(Buffer.from(await res.arrayBuffer()).equals(bytes.subarray(100000, 300000))).toBe(true);
  });
  it("a client hanging up mid-download leaves nothing pushing into the closed stream (was: Controller is already closed)", async () => {
    fs.mkdirSync(dataPath("files"), { recursive: true });
    fs.writeFileSync(dataPath("files/big.mp4"), Buffer.alloc(4_000_000, 7));
    const uncaught: unknown[] = [];
    const onErr = (e: unknown) => uncaught.push(e);
    process.on("uncaughtException", onErr);
    try {
      for (let i = 0; i < 3; i++) {
        const reader = (await get(["files", "big.mp4"])).body!.getReader();
        await sleep(30); // the file keeps reading ahead while the response waits
        reader.read().catch(() => undefined); // the socket drains: pull
        reader.cancel().catch(() => undefined); // …and the browser goes away in the same tick
        await sleep(30);
      }
    } finally {
      process.off("uncaughtException", onErr);
    }
    expect(uncaught).toEqual([]);
  });
});
