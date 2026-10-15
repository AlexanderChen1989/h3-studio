import { dlog } from "./log";
import type { LlmModel } from "./types";

/** Text, or OpenAI-style parts for vision models (`image_url` may be a data URL). */
export type ChatPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ChatMessage = { role: "system" | "user"; content: string | ChatPart[] };

/** OpenAI-compatible JSON chat completion (ported from web's requestJson). */
export async function chatJson(model: LlmModel, messages: ChatMessage[], opts: { temperature?: number; timeoutMs?: number; reasoningEffort?: "low" | "high" } = {}): Promise<unknown> {
  const url = `${model.endpoint.replace(/\/+$/, "")}/chat/completions`;
  const isZhipu = /open\.bigmodel\.cn/i.test(model.endpoint) || /^glm-/i.test(model.name);
  const images = messages.flatMap((m) => (typeof m.content === "string" ? [] : m.content)).filter((p) => p.type === "image_url").length;
  const call = `${model.name} @ ${new URL(url).host} · ${messages.length} messages${images ? `, ${images} image${images > 1 ? "s" : ""}` : ""}`;
  const t0 = Date.now();
  const timeoutMs = opts.timeoutMs ?? 90_000;
  // DeepSeek under load answers 200 at once, then only sends blank lines until it gets to the request.
  const timedOut = (e: unknown): boolean => (e as Error)?.name === "TimeoutError";
  const slow = `改写模型 ${model.name} ${Math.round(timeoutMs / 1000)} 秒内没有返回结果（服务繁忙时会一直排队），请稍后重试或换一个模型`;
  let r: Response;
  try {
    r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${model.key}` },
      body: JSON.stringify({
        model: model.name, messages, temperature: opts.temperature ?? 0.3, response_format: { type: "json_object" },
        ...(isZhipu ? { thinking: { type: "enabled", clear_thinking: false }, reasoning_effort: opts.reasoningEffort ?? "low" } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    dlog("llm", `${call} failed after ${Date.now() - t0}ms: ${(e as Error).message}`);
    throw new Error(timedOut(e) ? slow : `无法连接改写模型 ${model.name}：${(e as Error).message}`);
  }
  if (!r.ok) {
    const body = (await r.text()).slice(0, 300);
    dlog("llm", `${call} → ${r.status} in ${Date.now() - t0}ms: ${body}`);
    throw new Error(`改写模型返回 ${r.status}：${body}`);
  }
  let payload: { choices?: { message?: { content?: string } }[] };
  try {
    payload = (await r.json()) as typeof payload;
  } catch (e) {
    dlog("llm", `${call} → ${r.status}, ${timedOut(e) ? `no reply within ${timeoutMs}ms` : `unreadable reply after ${Date.now() - t0}ms: ${(e as Error).message}`}`);
    throw new Error(timedOut(e) ? slow : "改写模型返回的不是 JSON");
  }
  const content = payload.choices?.[0]?.message?.content ?? "";
  dlog("llm", `${call} → ${r.status} in ${Date.now() - t0}ms`);
  dlog("llm", `reply: ${content.slice(0, 4000)}`);
  const cleaned = content.replace(/^```(?:json)?\n?/m, "").replace(/\n?```$/m, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error("改写模型返回的不是 JSON");
  }
}
