import { h3Length, parseDims } from "../dims";
import { newId } from "../ids";
import { dlog } from "../log";
import * as repo from "../repo";
import { MING } from "../workflows/models";
import type { Workflow } from "../workflows/types";
import { comfyClient, comfyKey, FREE_NODE, type ComfyClient } from "./client";

/**
 * ComfyUI memory housekeeping. On video-pc two ComfyUIs share 85 GB of RAM, and systemd-oomd kills one under sustained
 * memory pressure (2026-10-22: 73 GB, 文生 FL2VA then 引用 REF2VA, each 21 GB, both still cached). ComfyUI keeps loaded
 * models in RAM until told otherwise, so it is asked to free them ahead of a job that loads other models (a free queued
 * in front of it), once a server has been idle for a while, and on idle servers when the machine runs low (/free).
 */
export type MemoryStats = { ramTotal: number; ramFree: number; vramTotal: number; vramFree: number; running: number; pending: number; at: number };
type Mem = {
  /** The model files of the jobs we queued there since its last free. */
  models?: Set<string>;
  stats?: MemoryStats;
  checkedAt?: number;
  /** Busy at the last check: checked every POLL_BUSY_MS then, to catch a job's peak. */
  busy?: boolean;
  /** When it was last seen busy (or first seen at all); idle time counts from here. */
  busyAt?: number;
  idleFreed?: boolean;
  lastFree?: { at: number; reason: string };
  /** Whether it has FREE_NODE, and when that was asked. */
  freeNode?: { ok: boolean; at: number };
  /** The memory frees we queued there that may still be in its queue or history. */
  freeIds?: Set<string>;
};
const POLL_MS = 15_000;
/** A server without FREE_NODE is asked again after this long (the node may have been installed meanwhile). */
const NODE_CHECK_MS = 10 * 60_000;
const POLL_BUSY_MS = 5_000;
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

/** The ComfyUIs the platform looks after: the ones its configs name, and no other. */
export const knownComfyUrls = (): string[] => [...repo.comfyUsers().keys()];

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

async function hasFreeNode(client: ComfyClient, m: Mem): Promise<boolean> {
  if (m.freeNode && (m.freeNode.ok || Date.now() - m.freeNode.at < NODE_CHECK_MS)) return m.freeNode.ok;
  m.freeNode = { ok: await client.hasNode(FREE_NODE), at: Date.now() };
  return m.freeNode.ok;
}

/**
 * Frees `client`'s memory at the current end of its queue: a FREE_NODE prompt, which runs ComfyUI's own /free between
 * the jobs ahead of it and the ones queued next. A plain /free acts only when the running prompt ends, however many
 * jobs wait behind it. Without the node (or when queueing it fails) it falls back to /free.
 */
async function queueFree(client: ComfyClient, reason: string): Promise<void> {
  const m = mem(client.base);
  try {
    if (await hasFreeNode(client, m)) {
      const id = await client.queuePrompt({ free: { class_type: FREE_NODE, inputs: { nonce: newId("fr") } } }, repo.getClientId());
      (m.freeIds ??= new Set()).add(id);
      m.lastFree = { at: Date.now(), reason };
      m.models = undefined;
      dlog("comfy", `free queued on ${client.base} (${id}): ${reason}`);
      return;
    }
  } catch (e) {
    dlog("comfy", `queued free (${reason}) failed, using /free: ${(e as Error).message}`);
  }
  await freeMemory(client, reason);
}

/**
 * Frees `client`'s memory as soon as the jobs queued there so far have run: after a job whose model must not stay loaded
 * (Drama 3's ~39 GB of pinned RAM), whatever the platform remembers about that server (it may have restarted since).
 */
export const releaseAfter = (client: ComfyClient, reason: string): Promise<void> => queueFree(client, reason);

/**
 * Models small enough to stay loaded beside any other (Ming 0.5B TTS, ~3 GB): a dialogue between two video jobs then
 * leaves the video model loaded, where a free would make both reload.
 */
const LIGHT_MODELS = new Set<string>([MING.tts, MING.vae]);

/** Before queueing `wf`: if it loads (heavy) models the jobs we queued there since its last free did not, free first. */
export async function beforeQueue(client: ComfyClient, wf: Workflow): Promise<void> {
  const m = mem(client.base);
  const files = modelFiles(wf).filter((f) => !LIGHT_MODELS.has(f));
  m.busyAt = Date.now();
  m.idleFreed = false;
  if (!files.length) return;
  if (m.models && files.some((f) => !m.models!.has(f))) await queueFree(client, "换模型");
  m.models = new Set([...(m.models ?? []), ...files]);
}

/** Reads each server's memory and queue (every POLL_MS, POLL_BUSY_MS while busy), records the running job's low point
 * and frees the idle servers that should be. */
export async function checkMemory(urls: string[]): Promise<void> {
  for (const url of new Set(urls.map(comfyKey))) {
    const m = mem(url);
    const now = Date.now();
    if (m.checkedAt !== undefined && now - m.checkedAt < (m.busy ? POLL_BUSY_MS : POLL_MS)) continue;
    m.checkedAt = now;
    const client = comfyClient(url);
    let stats: Awaited<ReturnType<ComfyClient["systemStats"]>>, q: Awaited<ReturnType<ComfyClient["queue"]>>;
    try { [stats, q] = await Promise.all([client.systemStats(), client.queue()]); } catch { m.stats = undefined; continue; }
    // A queued free that has run leaves an entry in ComfyUI's history, as our jobs do until they are settled.
    for (const id of m.freeIds ?? []) if (!q.free.includes(id)) { m.freeIds!.delete(id); void client.deleteHistory(id); }
    m.stats = { ...stats, running: q.running.length, pending: q.pending.length, at: now };
    m.busy = q.running.length + q.pending.length > 0;
    if (q.running.length) recordLowPoint(q.running[0], stats);
    if (m.busy) {
      m.busyAt = now;
      m.idleFreed = false;
      continue;
    }
    m.busyAt ??= now;
    if (stats.ramFree < LOW_RAM && now - (m.lastFree?.at ?? 0) >= LOW_RAM_EVERY_MS) await freeMemory(client, `内存不足（剩余 ${gb(stats.ramFree)} GB）`);
    else if (!m.idleFreed && now - m.busyAt >= IDLE_FREE_MS && (await freeMemory(client, "空闲 10 分钟"))) m.idleFreed = true;
  }
}

/** The running job (if it is one of ours) keeps the machine's lowest free RAM seen while it runs. */
function recordLowPoint(promptId: string, stats: { ramTotal: number; ramFree: number }): void {
  const job = repo.getJobByPromptId(promptId);
  if (!job || (job.meta.mem && job.meta.mem.minFree <= stats.ramFree)) return;
  repo.updateJob(job.id, { meta: { ...job.meta, mem: { total: stats.ramTotal, minFree: stats.ramFree } } });
}

/** Above this share of the machine's RAM in use, systemd-oomd may soon kill a ComfyUI (it did at about 95 %). */
const RISK_SHARE = 0.9;
/** Comparable runs: within this range of frames × pixels of the segment at hand. */
const COMPARABLE = [0.8, 1.25];
const RISK_RUNS = 5;
const segmentLoad = (genDims: string | undefined, durationSec: number | undefined): number | null => {
  const d = parseDims(genDims);
  return d && durationSec ? d.width * d.height * h3Length(durationSec) : null;
};
export type MemoryRisk = { peakUsed: number; total: number; jobs: number };
/**
 * Whether a segment of `genDims` and `durationSec` on the ComfyUI at `url` is likely to run the machine out of RAM:
 * the median peak of the last few comparable runs there (recorded by recordLowPoint) at RISK_SHARE or more.
 */
export function memoryRisk(url: string, genDims: string, durationSec: number): MemoryRisk | null {
  const load = segmentLoad(genDims, durationSec);
  if (!load) return null;
  const key = comfyKey(url);
  const runs = repo.recentJobs("segment", 300).filter((j) => {
    const l = j.meta.mem && j.comfyUrl && comfyKey(j.comfyUrl) === key ? segmentLoad(j.meta.genDims, j.meta.durationSec) : null;
    return l !== null && l >= COMPARABLE[0] * load && l <= COMPARABLE[1] * load;
  }).slice(0, RISK_RUNS);
  if (!runs.length) return null;
  const used = runs.map((j) => j.meta.mem!.total - j.meta.mem!.minFree).sort((a, b) => a - b);
  const mid = used.length >> 1;
  const peakUsed = used.length % 2 ? used[mid] : (used[mid - 1] + used[mid]) / 2;
  const total = runs[0].meta.mem!.total;
  return peakUsed >= RISK_SHARE * total ? { peakUsed, total, jobs: runs.length } : null;
}
