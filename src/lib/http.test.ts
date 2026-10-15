import { describe, expect, it } from "vitest";
import { z } from "zod";
import { captureDebugLog, restoreDebugLog } from "@/test/debug-log";
import { ComfyError } from "./comfy/client";
import { route, UserError } from "./http";

describe("API errors in the debug log (H3V_DEBUG=1)", () => {
  restoreDebugLog();
  it("logs the request and the message of each error it answers", async () => {
    const out = captureDebugLog();
    const post = (url: string) => new Request(url, { method: "POST" });
    expect((await route(async (_req: Request) => { throw new UserError("片段正在生成中", 409); })(post("http://x/api/segments/sg_1/generate"))).status).toBe(409);
    expect((await route(async (_req: Request) => { throw new ComfyError("ComfyUI 未连接：fetch failed"); })(post("http://x/api/videos/vd_1/post"))).status).toBe(503);
    expect((await route(async (_req: Request) => z.object({ n: z.number({ error: "n 必须是数字" }) }).parse({}) && Response.json({}))(post("http://x/api/settings"))).status).toBe(400);
    expect(out).toEqual([
      "api     POST /api/segments/sg_1/generate → 409 片段正在生成中",
      "api     POST /api/videos/vd_1/post → 503 ComfyUI 未连接：fetch failed",
      "api     POST /api/settings → 400 n 必须是数字",
    ]);
  });
});
