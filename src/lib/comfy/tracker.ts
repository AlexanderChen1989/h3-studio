import { outsideAuth } from "../auth/context";
import { debugOn, dlog } from "../log";
import * as repo from "../repo";
import type { Job } from "../types";
import { ComfyError, comfyClient, historyOutcome, type ComfyClient, type HistoryEntry } from "./client";
import { cancelTargets, failJob, finalizeJob } from "./finalize";

type State = {
  ws: WebSocket | null; wsUrl: string | null; connected: boolean; error?: string; retry: number;
  /** When the current socket started connecting; an attempt still pending after CONNECT_MS is abandoned. */
  connectingSince?: number;
  timer: ReturnType<typeof setInterval> | null; positions: Map<string, number>; samplerDone: Set<string>;
  busy: Set<string>; lastWrite: Map<string, number>; downloadRetries: Map<string, number>;
  /** Prompt ComfyUI is executing for us (preview events carry no prompt id; ComfyUI runs one prompt at a time). */
  current: string | null; previews: Map<string, LivePreview>;
  /** Latest sampler step per job, stamped on ComfyUI's default previews (they carry no step). */
  steps: Map<string, { step: number; total: number }>;
};
const g = globalThis as unknown as { __h3vTracker?: State };
const S = (): State => (g.__h3vTracker ??= { ws: null, wsUrl: null, connected: false, retry: 0, timer: null, positions: new Map(), samplerDone: new Set(), busy: new Set(), lastWrite: new Map(), downloadRetries: new Map(), current: null, previews: new Map(), steps: new Map() });
const LOST_MS = 30_000;
const CONNECT_MS = 15_000;
const MAX_DOWNLOAD_RETRIES = 5;

export function resetTrackerForTests(): void {
  const s = S();
  if (s.timer) clearInterval(s.timer);
  s.wsUrl = null; // a reconnect already scheduled for this state stands down
  s.ws?.close();
  g.__h3vTracker = undefined;
}

export function trackerStatus(): { connected: boolean; error?: string } {
  const s = S();
  return { connected: s.connected, error: s.connected ? undefined : s.error };
}
export const queuePosition = (jobId: string): number | null => S().positions.get(jobId) ?? null;

export function ensureTracker(): void {
  if (process.env.H3V_DISABLE_TRACKER === "1") return;
  // Started by whichever request comes first, but the socket and the timer work for every user's jobs.
  outsideAuth(() => {
    const s = S();
    const url = comfyClient().wsUrl(repo.getClientId());
    const stuck = !s.connected && Date.now() - (s.connectingSince ?? 0) > CONNECT_MS;
    if (!s.ws || s.wsUrl !== url || stuck) connect(s, url);
    s.timer ??= setInterval(() => void reconcile().catch(() => undefined), 2000);
  });
}

function connect(s: State, url: string): void {
  const prev = s.ws;
  s.ws = null;
  prev?.close();
  s.wsUrl = url;
  s.connected = false;
  s.connectingSince = Date.now();
  let ws: WebSocket;
  try { ws = new WebSocket(url); } catch (e) { s.error = (e as Error).message; return; }
  ws.binaryType = "arraybuffer";
  s.ws = ws;
  ws.onopen = () => { s.connected = true; s.error = undefined; s.retry = 0; dlog("ws", `connected ${url}`); };
  ws.onmessage = (ev) => {
    try {
      if (typeof ev.data === "string") handleMessage(JSON.parse(ev.data));
      else handleBinary(Buffer.from(ev.data as ArrayBuffer));
    } catch { /* malformed frame */ }
  };
  // A failed handshake fires "error" without a "close" in Node, so both mean the socket is gone.
  const lost = () => {
    if (s.ws !== ws) return;
    s.connected = false;
    s.ws = null;
    try { ws.close(); } catch { /* already closing */ }
    const delay = Math.min(30_000, 1000 * 2 ** s.retry++);
    dlog("ws", `lost ${url}${s.error ? ` (${s.error})` : ""}, retry in ${delay}ms`);
    setTimeout(() => { if (!s.ws && s.wsUrl === url) connect(s, url); }, delay);
  };
  ws.onerror = () => { s.error = "无法连接 ComfyUI WebSocket"; lost(); };
  ws.onclose = lost;
}

function writeProgress(job: Job, pct: number): void {
  const s = S();
  const now = Date.now();
  if (now - (s.lastWrite.get(job.id) ?? 0) < 400) return;
  s.lastWrite.set(job.id, now);
  repo.updateJob(job.id, { status: "running", startedAt: job.startedAt ?? now, progress: Math.max(job.progress, Math.round(pct * 10) / 10) });
}

/** Latest live preview of a running job (KJNodes ModelPreviewOverrideKJ: animated mp4 / webp; ComfyUI's per-step jpeg for images). */
export type LivePreview = { data: Buffer; mime: string; w: number; h: number; step: number; total: number; at: number };

/** The job's latest preview while it is still active; finished jobs drop theirs. */
export function livePreview(jobId: string): LivePreview | null {
  const s = S();
  const p = s.previews.get(jobId);
  if (!p) return null;
  const job = repo.getJob(jobId);
  if (job && repo.isActive(job)) return p;
  s.previews.delete(jobId);
  s.steps.delete(jobId);
  return null;
}

function storePreview(data: Record<string, unknown>): void {
  const s = S();
  const job = s.current ? repo.getJobByPromptId(s.current) : undefined;
  if (!job || !repo.isActive(job) || typeof data.image !== "string" || !data.image) return;
  s.previews.set(job.id, {
    data: Buffer.from(data.image, "base64"), mime: typeof data.mime === "string" ? data.mime : "image/jpeg",
    w: Number(data.w) || 0, h: Number(data.h) || 0, step: Number(data.step) || 0, total: Number(data.total) || 0, at: Date.now(),
  });
}

/**
 * ComfyUI's default sampler previews (binary frames): type 1 = [format u32: 1 jpeg / 2 png][image], type 4 =
 * [metadata length u32][metadata json][image]. Kept for image jobs only; segments preview through the KJ override.
 */
export function handleBinary(buf: Buffer): void {
  outsideAuth(() => onBinary(buf));
}
function onBinary(buf: Buffer): void {
  if (buf.length < 8) return;
  const s = S();
  const type = buf.readUInt32BE(0);
  let promptId = s.current, mime: string, data: Buffer;
  if (type === 1) {
    mime = buf.readUInt32BE(4) === 2 ? "image/png" : "image/jpeg";
    data = buf.subarray(8);
  } else if (type === 4) {
    const len = buf.readUInt32BE(4);
    const meta = JSON.parse(buf.subarray(8, 8 + len).toString("utf8")) as { prompt_id?: unknown; image_type?: unknown };
    if (typeof meta.prompt_id === "string") promptId = meta.prompt_id;
    mime = meta.image_type === "image/png" ? "image/png" : "image/jpeg";
    data = buf.subarray(8 + len);
  } else return;
  const job = promptId ? repo.getJobByPromptId(promptId) : undefined;
  if (!job || job.kind !== "image" || !repo.isActive(job) || !data.length) return;
  const st = s.steps.get(job.id);
  s.previews.set(job.id, { data: Buffer.from(data), mime, w: 0, h: 0, step: st?.step ?? 0, total: st?.total ?? 0, at: Date.now() });
}

/** Sampler node ids in run order ("sample,refineSample" when Refine adds a second pass). */
const samplerNodes = (job: Job): string[] => (job.samplerNode ? job.samplerNode.split(",") : []);

type Msg = { type: string; data?: Record<string, unknown> };
export function handleMessage(msg: Msg): void {
  outsideAuth(() => onMessage(msg));
}
function onMessage(msg: Msg): void {
  if (msg.type === "kj_preview_override") return storePreview(msg.data ?? {});
  const pid = msg.data?.prompt_id;
  if (typeof pid !== "string") return;
  trackCurrent(msg.type, pid, msg.data?.node);
  const job = repo.getJobByPromptId(pid);
  if (!job || !repo.isActive(job)) return;
  if (debugOn()) logEvent(job, msg);
  const s = S();
  switch (msg.type) {
    case "execution_start":
      repo.updateJob(job.id, { status: "running", startedAt: job.startedAt ?? Date.now(), progress: Math.max(job.progress, 2) });
      break;
    case "executing": {
      const node = msg.data?.node;
      if (node == null) void settle(job.id);
      else if (s.samplerDone.has(job.id) && !samplerNodes(job).includes(String(node))) {
        s.lastWrite.delete(job.id); // one-off milestone: never throttled away right after the last sampler step
        writeProgress(job, 92);
      }
      else if (job.status === "queued") repo.updateJob(job.id, { status: "running", startedAt: Date.now() });
      break;
    }
    case "progress": {
      const value = Number(msg.data?.value);
      const max = Number(msg.data?.max);
      const nodes = samplerNodes(job);
      const pass = nodes.length ? nodes.indexOf(String(msg.data?.node)) : 0;
      if (!(max > 0) || pass < 0) break;
      s.steps.set(job.id, { step: value, total: max });
      s.lastWrite.delete(job.id);
      writeProgress(job, 5 + (85 * (pass + Math.min(1, value / max))) / Math.max(1, nodes.length));
      if (value >= max && pass === Math.max(0, nodes.length - 1)) s.samplerDone.add(job.id);
      break;
    }
    case "execution_success":
      void settle(job.id);
      break;
    case "execution_error":
      void failJob(job, `${String(msg.data?.node_type ?? "")} ${String(msg.data?.exception_message ?? "执行失败")}`.trim().slice(0, 500), comfyClient());
      break;
    case "execution_interrupted":
      void cancelTargets(job, comfyClient());
      break;
  }
}

/** Lifecycle events worth a line; per-node chatter such as `progress_state` / `executed` is left out. */
const LOGGED_EVENTS = new Set(["execution_start", "execution_cached", "execution_success", "execution_interrupted"]);
function logEvent(job: Job, msg: Msg): void {
  const d = msg.data ?? {};
  const nodes = samplerNodes(job);
  if (msg.type === "progress") {
    if (!nodes.length || nodes.includes(String(d.node))) dlog("ws", `${job.id} ${String(d.node)} step ${String(d.value)}/${String(d.max)}`);
  } else if (msg.type === "executing") dlog("ws", `${job.id} executing ${d.node == null ? "(finished)" : String(d.node)}`);
  else if (msg.type === "execution_error") dlog("ws", `${job.id} execution_error ${String(d.node_type ?? "")}: ${String(d.exception_message ?? "").trim()}`);
  else if (LOGGED_EVENTS.has(msg.type)) dlog("ws", `${job.id} ${msg.type}`);
}

function trackCurrent(type: string, pid: string, node: unknown): void {
  const s = S();
  // A socket that (re)connected mid-run missed execution_start: the prompt's sampler progress tells us instead.
  if (type === "execution_start" || (type === "progress" && !s.current)) s.current = pid;
  else if (s.current === pid && (type === "execution_success" || type === "execution_error" || type === "execution_interrupted" || (type === "executing" && node == null))) s.current = null;
}

/** Fetch history for a job and finish it; network errors leave it for the next reconcile. */
export const settle = (jobId: string, client: ComfyClient = comfyClient()): Promise<void> => outsideAuth(() => settleJob(jobId, client));
async function settleJob(jobId: string, client: ComfyClient): Promise<void> {
  const s = S();
  if (s.busy.has(jobId)) return;
  s.busy.add(jobId);
  try {
    const job = repo.getJob(jobId);
    if (!job || !repo.isActive(job)) return;
    let entry: HistoryEntry | null;
    try { entry = await client.history(job.promptId); } catch (e) { return dlog("job", `${job.id} history unavailable, will retry: ${(e as Error).message}`); }
    if (!entry) return;
    const outcome = historyOutcome(entry);
    if (outcome.kind === "interrupted") return void (await cancelTargets(job, client));
    if (outcome.kind === "error") return void (await failJob(job, outcome.message, client));
    try {
      await finalizeJob(job, entry, client);
      s.downloadRetries.delete(jobId);
    } catch (e) {
      // Network trouble while fetching outputs is transient: keep the job (and ComfyUI's history) for the next pass.
      const tries = (s.downloadRetries.get(jobId) ?? 0) + 1;
      if (e instanceof ComfyError && tries < MAX_DOWNLOAD_RETRIES) {
        dlog("job", `${jobId} download failed (try ${tries}/${MAX_DOWNLOAD_RETRIES}, will retry): ${(e as Error).message}`);
        return void s.downloadRetries.set(jobId, tries);
      }
      s.downloadRetries.delete(jobId);
      await failJob(job, `结果处理失败：${(e as Error).message}`.slice(0, 500), client);
    }
  } finally {
    s.busy.delete(jobId);
    s.samplerDone.delete(jobId);
    const j = repo.getJob(jobId);
    if (!j || !repo.isActive(j)) s.steps.delete(jobId);
  }
}

export const reconcile = (client: ComfyClient = comfyClient()): Promise<void> => outsideAuth(() => reconcileAll(client));
async function reconcileAll(client: ComfyClient): Promise<void> {
  const s = S();
  const active = repo.listActiveJobs();
  if (!active.length) return void s.positions.clear();
  let q: { running: string[]; pending: string[] };
  try { q = await client.queue(); } catch { return; }
  const order = [...q.running, ...q.pending];
  s.positions.clear();
  for (const snapshot of active) {
    // Earlier iterations await finalizes; re-read so a job settled meanwhile is never judged on the old snapshot.
    const job = repo.getJob(snapshot.id);
    if (!job || !repo.isActive(job) || s.busy.has(job.id)) continue;
    const idx = order.indexOf(job.promptId);
    if (idx >= 0) {
      s.positions.set(job.id, idx);
      if (idx < q.running.length && job.status === "queued") repo.updateJob(job.id, { status: "running", startedAt: Date.now() });
      continue;
    }
    let entry: HistoryEntry | null;
    try { entry = await client.history(job.promptId); } catch { continue; }
    if (entry) await settle(job.id, client);
    else if (Date.now() - (job.startedAt ?? job.createdAt) > LOST_MS && !s.busy.has(job.id)) await failJob(job, "ComfyUI 丢失了该任务（服务可能已重启）", client);
  }
}

export async function cancelJob(jobId: string, client: ComfyClient = comfyClient()): Promise<void> {
  const job = repo.getJob(jobId);
  if (!job || !repo.isActive(job)) return;
  // Ask ComfyUI what is really running (the DB can lag a just-started job), drop it from pending first, then interrupt it.
  let running = job.status === "running";
  try { running = (await client.queue()).running.includes(job.promptId); } catch { /* fall back to DB status */ }
  try { await client.deletePending([job.promptId]); } catch { /* best effort */ }
  if (running) try { await client.interrupt(job.promptId); } catch { /* best effort */ }
  await cancelTargets(job, client);
}

/** 终止全部: the active jobs in the current 查看范围 (an ordinary user's own). */
export async function cancelAll(client: ComfyClient = comfyClient()): Promise<void> {
  const active = repo.listActiveJobs().filter((j) => repo.inScope(j.ownerId));
  if (!active.length) return;
  let running = active.filter((j) => j.status === "running").map((j) => j.promptId);
  try { running = (await client.queue()).running; } catch { /* fall back to DB status */ }
  // Remove every pending prompt before interrupting, so ComfyUI cannot promote our next job in between.
  try { await client.deletePending(active.map((j) => j.promptId)); } catch { /* best effort */ }
  for (const j of active) if (running.includes(j.promptId)) try { await client.interrupt(j.promptId); } catch { /* best effort */ }
  for (const j of active) await cancelTargets(j, client);
}
