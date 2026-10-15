import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureDebugLog, restoreDebugLog } from "@/test/debug-log";
import { chatJson } from "./llm";

const model = { id: "m1", name: "deepseek-chat", provider: "DeepSeek", endpoint: "https://api.deepseek.com/v1", key: "sk-secret" };
const msgs = [
  { role: "system" as const, content: "改写" },
  { role: "user" as const, content: [{ type: "text" as const, text: "雨夜" }, { type: "image_url" as const, image_url: { url: "data:image/png;base64,AAAA" } }] },
];

describe("LLM calls in the debug log (H3V_DEBUG=1)", () => {
  restoreDebugLog();
  afterEach(() => vi.unstubAllGlobals());

  it("logs the model, what was sent, the status and the reply, never the key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ choices: [{ message: { content: '{"prompt":"雨夜街头"}' } }] })));
    const out = captureDebugLog();
    expect(await chatJson(model, msgs)).toEqual({ prompt: "雨夜街头" });
    expect(out).toEqual([
      expect.stringMatching(/^llm +deepseek-chat @ api\.deepseek\.com · 2 messages, 1 image → 200 in \d+ms$/),
      'llm     reply: {"prompt":"雨夜街头"}',
    ]);
    expect(out.join("\n")).not.toContain("sk-secret");
  });

  it("logs a failed call", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("invalid api key", { status: 401 })));
    const out = captureDebugLog();
    await expect(chatJson(model, msgs)).rejects.toThrow(/401/);
    expect(out).toEqual([expect.stringMatching(/^llm +deepseek-chat @ api\.deepseek\.com · 2 messages, 1 image → 401 in \d+ms: invalid api key$/)]);
  });
});

describe("a model that is still queueing", () => {
  restoreDebugLog();
  let server: http.Server | undefined;
  afterEach(() => new Promise<void>((res) => { server?.closeAllConnections(); server ? server.close(() => res()) : res(); }));

  // DeepSeek under load answers 200 at once and then only sends blank lines until it gets to the request.
  it("gives up at the timeout with a readable reason, and logs it", async () => {
    server = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      const tick = setInterval(() => res.write("\n"), 100);
      res.on("close", () => clearInterval(tick));
    });
    await new Promise<void>((res) => server!.listen(0, "127.0.0.1", () => res()));
    const { port } = server.address() as AddressInfo;
    const out = captureDebugLog();
    const t0 = Date.now();
    await expect(chatJson({ ...model, endpoint: `http://127.0.0.1:${port}/v1` }, msgs, { timeoutMs: 1000 }))
      .rejects.toThrow("改写模型 deepseek-chat 1 秒内没有返回结果（服务繁忙时会一直排队），请稍后重试或换一个模型");
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(out).toEqual([expect.stringMatching(new RegExp(`^llm +deepseek-chat @ 127\\.0\\.0\\.1:${port} · 2 messages, 1 image → 200, no reply within 1000ms$`))]);
  });
});
