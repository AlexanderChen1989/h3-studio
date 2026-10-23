import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { dataPath } from "../files";
import { dlog, dumpWorkflow } from "../log";
import { currentConfig } from "../repo/configs";
import type { Workflow } from "../workflows/types";

export type ComfyFileRef = { filename: string; subfolder: string; type: string };
export type HistoryEntry = {
  status?: { status_str?: string; completed?: boolean; messages?: [string, Record<string, unknown>][] };
  outputs?: Record<string, Record<string, unknown>>;
};
export type HistoryOutcome = { kind: "success" } | { kind: "error"; message: string } | { kind: "interrupted" };
type PromptErrorBody = { error?: { message?: string }; node_errors?: Record<string, { class_type?: string; errors?: { message?: string; details?: string }[] }> };

export class ComfyError extends Error {}
/** comfy-nodes/h3v_free_memory: a prompt of this node alone frees ComfyUI's memory at its place in the queue. */
export const FREE_NODE = "H3VFreeMemory";

const JSON_HEADERS = { "content-type": "application/json" };
/** Polled every few seconds (tracker, status bar): only failures reach the debug log. */
const POLLS = /^\/(queue|system_stats)$/;

export class ComfyClient {
  readonly base: string;
  constructor(baseUrl: string, private readonly fetchImpl: typeof fetch = fetch) {
    this.base = baseUrl.replace(/\/+$/, "");
  }

  private async req(p: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
    const { timeoutMs = 15_000, ...rest } = init;
    const method = rest.method ?? "GET";
    const t0 = Date.now();
    try {
      const res = await this.fetchImpl(this.base + p, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
      if (!(method === "GET" && res.ok && POLLS.test(p))) dlog("comfy", `${method} ${p} ${res.status} ${Date.now() - t0}ms`);
      return res;
    } catch (e) {
      dlog("comfy", `${method} ${p} failed after ${Date.now() - t0}ms: ${(e as Error).message}`);
      throw new ComfyError(`ComfyUI 未连接：${(e as Error).message}`);
    }
  }

  private async json<T>(p: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
    const res = await this.req(p, init);
    if (!res.ok) throw new ComfyError(`ComfyUI ${p} 返回 ${res.status}：${(await res.text()).slice(0, 300)}`);
    return (await res.json()) as T;
  }

  async ping(): Promise<{ ok: true; latencyMs: number } | { ok: false; error: string }> {
    const t0 = Date.now();
    try {
      await this.json("/system_stats", { timeoutMs: 4000 });
      return { ok: true, latencyMs: Date.now() - t0 };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  /** The machine's RAM and the first GPU's VRAM, in bytes (free RAM counts what the OS can reclaim). */
  async systemStats(): Promise<{ ramTotal: number; ramFree: number; vramTotal: number; vramFree: number }> {
    type Stats = { system?: { ram_total?: number; ram_free?: number }; devices?: { vram_total?: number; vram_free?: number }[] };
    const { system = {}, devices = [] } = await this.json<Stats>("/system_stats", { timeoutMs: 4000 });
    return { ramTotal: system.ram_total ?? 0, ramFree: system.ram_free ?? 0, vramTotal: devices[0]?.vram_total ?? 0, vramFree: devices[0]?.vram_free ?? 0 };
  }

  /** Unloads every model and clears the node cache: at once when idle, otherwise after the prompt it is running. */
  async free(): Promise<void> {
    const res = await this.req("/free", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ unload_models: true, free_memory: true }) });
    if (!res.ok) throw new ComfyError(`ComfyUI /free 返回 ${res.status}`);
  }

  async upload(localPath: string, remoteName: string): Promise<string> {
    const form = new FormData();
    const blob = await fs.openAsBlob(localPath);
    form.append("image", blob, remoteName);
    form.append("type", "input");
    form.append("overwrite", "true");
    const r = await this.json<{ name: string; subfolder?: string }>("/upload/image", { method: "POST", body: form, timeoutMs: 600_000 });
    const remote = r.subfolder ? `${r.subfolder}/${r.name}` : r.name;
    dlog("comfy", `uploaded ${path.basename(localPath)} (${(blob.size / 1024 / 1024).toFixed(1)} MB) → ${remote}`);
    return remote;
  }

  async queuePrompt(prompt: Workflow, clientId: string): Promise<string> {
    const dump = dumpWorkflow(prompt);
    if (dump) dlog("comfy", `workflow · ${Object.keys(prompt).length} nodes → ${dataPath(dump)}`);
    const res = await this.req("/prompt", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ prompt, client_id: clientId }) });
    const body = (await res.json().catch(() => ({}))) as PromptErrorBody & { prompt_id?: string };
    if (!res.ok || !body.prompt_id) {
      const message = formatPromptError(body, res.status);
      dlog("comfy", `rejected: ${message}`);
      throw new ComfyError(message);
    }
    dlog("comfy", `queued ${body.prompt_id}`);
    return body.prompt_id;
  }

  async interrupt(promptId: string): Promise<void> {
    await this.req("/interrupt", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ prompt_id: promptId }) });
  }

  async deletePending(ids: string[]): Promise<void> {
    await this.req("/queue", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ delete: ids }) });
  }

  /** Prompt ids in run order; the memory frees we queue between jobs (FREE_NODE prompts) are listed apart in `free`. */
  async queue(): Promise<{ running: string[]; pending: string[]; free: string[] }> {
    const q = await this.json<{ queue_running?: unknown[][]; queue_pending?: unknown[][] }>("/queue", { timeoutMs: 5000 });
    const sorted = (items: unknown[][] = []) => [...items].sort((a, b) => Number(a[0]) - Number(b[0]));
    const isFree = (item: unknown[]) => Object.values((item[2] ?? {}) as Workflow).some((n) => n?.class_type === FREE_NODE);
    const ids = (items: unknown[][]) => items.filter((i) => !isFree(i)).map((i) => String(i[1]));
    const all = [...sorted(q.queue_running), ...sorted(q.queue_pending)];
    return { running: ids(sorted(q.queue_running)), pending: ids(sorted(q.queue_pending)), free: all.filter(isFree).map((i) => String(i[1])) };
  }

  /** Whether the server has the node `classType` installed. */
  async hasNode(classType: string): Promise<boolean> {
    const info = await this.json<Record<string, unknown>>(`/object_info/${encodeURIComponent(classType)}`, { timeoutMs: 5000 });
    return classType in info;
  }

  async history(promptId: string): Promise<HistoryEntry | null> {
    const h = await this.json<Record<string, HistoryEntry>>(`/history/${encodeURIComponent(promptId)}`, { timeoutMs: 8000 });
    return h[promptId] ?? null;
  }

  async download(ref: ComfyFileRef, destAbs: string): Promise<void> {
    const qs = new URLSearchParams({ filename: ref.filename, subfolder: ref.subfolder ?? "", type: ref.type });
    const res = await this.req(`/view?${qs}`, { timeoutMs: 600_000 });
    if (!res.ok || !res.body) throw new ComfyError(`下载 ${ref.filename} 失败：${res.status}`);
    fs.mkdirSync(path.dirname(destAbs), { recursive: true });
    await pipeline(Readable.fromWeb(res.body as unknown as WebReadableStream), fs.createWriteStream(destAbs));
  }

  /** Best effort: removes inputs/outputs via the tenant's vp_stateless_api route. */
  async cleanup(files: ComfyFileRef[]): Promise<void> {
    if (!files.length) return;
    try { await this.req("/vp/stateless/cleanup", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ files }) }); } catch { /* best effort */ }
  }

  async deleteHistory(promptId: string): Promise<void> {
    try { await this.req("/history", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ delete: [promptId] }) }); } catch { /* best effort */ }
  }

  wsUrl(clientId: string): string {
    return `${this.base.replace(/^http/, "ws")}/ws?clientId=${encodeURIComponent(clientId)}`;
  }
}

export function formatPromptError(body: PromptErrorBody, status: number): string {
  const parts = [body.error?.message ?? `HTTP ${status}`];
  for (const [id, e] of Object.entries(body.node_errors ?? {})) {
    const first = e.errors?.[0];
    if (first) parts.push(`${e.class_type ?? id}: ${first.message ?? ""}${first.details ? ` (${first.details})` : ""}`);
  }
  return `ComfyUI 拒绝任务：${parts.join("；")}`.slice(0, 500);
}

export function outputFiles(entry: HistoryEntry): ComfyFileRef[] {
  const out: ComfyFileRef[] = [];
  for (const node of Object.values(entry.outputs ?? {}))
    for (const value of Object.values(node))
      if (Array.isArray(value))
        for (const item of value as Record<string, unknown>[])
          if (item && typeof item === "object" && typeof item.filename === "string" && item.type === "output")
            out.push({ filename: item.filename, subfolder: String(item.subfolder ?? ""), type: "output" });
  return out;
}

export function historyOutcome(entry: HistoryEntry): HistoryOutcome {
  if (entry.status?.status_str !== "error") return { kind: "success" };
  const msgs = entry.status.messages ?? [];
  if (msgs.some(([k]) => k === "execution_interrupted")) return { kind: "interrupted" };
  const d = msgs.find(([k]) => k === "execution_error")?.[1];
  const message = d ? `${String(d.node_type ?? "")}: ${String(d.exception_message ?? "").trim()}` : "ComfyUI 执行失败";
  return { kind: "error", message: message.slice(0, 500) };
}

/** One server, however its address was typed: no trailing slash. */
export const comfyKey = (url: string): string => url.replace(/\/+$/, "");
let factory: (url: string) => ComfyClient = (url) => new ComfyClient(url);
/** A client for `url`; by default the ComfyUI of the signed-in user's config (the template's outside a request). */
export const comfyClient = (url: string = currentConfig().comfyUrl): ComfyClient => factory(comfyKey(url));
export function setComfyClientFactory(f: (url: string) => ComfyClient): void {
  factory = f;
}
