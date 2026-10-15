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
