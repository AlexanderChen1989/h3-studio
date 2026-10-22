import { dlog } from "../log";
import * as repo from "../repo";
import type { Workflow } from "../workflows/types";
import { comfyClient, comfyKey, type ComfyClient } from "./client";

/**
 * ComfyUI memory housekeeping. On video-pc two ComfyUIs share 85 GB of RAM, and systemd-oomd kills one under sustained
 * memory pressure (2026-10-22: 73 GB, 文生 FL2VA then 引用 REF2VA, each 21 GB, both still cached). ComfyUI keeps loaded
 * models in RAM until told otherwise, so it is asked to free them (/free) before a job that loads other models, once a
 * server has been idle for a while, and on idle servers when the machine runs low.
 */
export type MemoryStats = { ramTotal: number; ramFree: number; vramTotal: number; vramFree: number; running: number; pending: number; at: number };
type Mem = {
  /** The model files of the jobs we queued there since its last free. */
  models?: Set<string>;
  stats?: MemoryStats;
  checkedAt?: number;
  /** When it was last seen busy (or first seen at all); idle time counts from here. */
  busyAt?: number;
  idleFreed?: boolean;
  lastFree?: { at: number; reason: string };
};
const POLL_MS = 15_000;
const IDLE_FREE_MS = 10 * 60_000;
const LOW_RAM = 16 * 2 ** 30;
const LOW_RAM_EVERY_MS = 2 * 60_000;

const g = globalThis as unknown as { __h3vMemory?: Map<string, Mem> };
const mem = (url: string): Mem => {
  const all = (g.__h3vMemory ??= new Map());
  const key = comfyKey(url);
  let m = all.get(key);
  if (!m) all.set(key, (m = {}));
  return m;
};
export const resetMemoryForTests = (): void => void (g.__h3vMemory = undefined);
export const memoryStatus = (url: string): { stats?: MemoryStats; lastFree?: { at: number; reason: string } } => {
  const { stats, lastFree } = mem(url);
  return { stats, lastFree };
};
const gb = (bytes: number) => (bytes / 2 ** 30).toFixed(1);

/** H3V_COMFY_WATCH: more ComfyUIs (comma-separated) kept in check, e.g. another one sharing the machine's RAM. */
export const watchedComfyUrls = (): string[] => (process.env.H3V_COMFY_WATCH ?? "").split(",").map((u) => comfyKey(u.trim())).filter(Boolean);
/** Every ComfyUI the configs name, then the watched ones. */
export const knownComfyUrls = (): string[] => [...new Set([...repo.comfyUsers().keys(), ...watchedComfyUrls()])];

/** The weights a workflow loads (string inputs naming model files); LoRAs only patch a loaded model and are left out. */
export function modelFiles(wf: Workflow): string[] {
  const files = new Set<string>();
  for (const node of Object.values(wf))
    for (const [k, v] of Object.entries(node.inputs))
      if (typeof v === "string" && k !== "lora_name" && /\.(safetensors|ckpt|pth?|gguf|bin)$/i.test(v)) files.add(v);
  return [...files];
}

/** Asks `client`'s ComfyUI to free its memory; best effort (false when it does not answer). */
export async function freeMemory(client: ComfyClient, reason: string): Promise<boolean> {
  const m = mem(client.base);
  try {
    await client.free();
  } catch (e) {
    dlog("comfy", `free (${reason}) failed: ${(e as Error).message}`);
    return false;
  }
  m.lastFree = { at: Date.now(), reason };
  m.models = undefined;
  dlog("comfy", `free ${client.base}: ${reason}`);
  return true;
}

/** Before queueing `wf`: if it loads models the jobs we queued there since its last free did not, free first. */
export async function beforeQueue(client: ComfyClient, wf: Workflow): Promise<void> {
  const m = mem(client.base);
  const files = modelFiles(wf);
  m.busyAt = Date.now();
  m.idleFreed = false;
  if (m.models && files.some((f) => !m.models!.has(f))) await freeMemory(client, "换模型");
  m.models = new Set([...(m.models ?? []), ...files]);
}

/** Reads each server's memory and queue (every POLL_MS) and frees the idle ones that should be. */
export async function checkMemory(urls: string[]): Promise<void> {
  for (const url of new Set(urls.map(comfyKey))) {
    const m = mem(url);
    const now = Date.now();
    if (m.checkedAt !== undefined && now - m.checkedAt < POLL_MS) continue;
    m.checkedAt = now;
    const client = comfyClient(url);
    let stats: Awaited<ReturnType<ComfyClient["systemStats"]>>, q: { running: string[]; pending: string[] };
    try { [stats, q] = await Promise.all([client.systemStats(), client.queue()]); } catch { m.stats = undefined; continue; }
    m.stats = { ...stats, running: q.running.length, pending: q.pending.length, at: now };
    if (q.running.length || q.pending.length) {
      m.busyAt = now;
      m.idleFreed = false;
      continue;
    }
    m.busyAt ??= now;
    if (stats.ramFree < LOW_RAM && now - (m.lastFree?.at ?? 0) >= LOW_RAM_EVERY_MS) await freeMemory(client, `内存不足（剩余 ${gb(stats.ramFree)} GB）`);
    else if (!m.idleFreed && now - m.busyAt >= IDLE_FREE_MS && (await freeMemory(client, "空闲 10 分钟"))) m.idleFreed = true;
  }
}
