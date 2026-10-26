import { outsideAuth } from "../auth/context";
import { debugOn, dlog } from "../log";
import * as repo from "../repo";
import type { Job } from "../types";
import { ComfyError, comfyClient, comfyKey, historyOutcome, type ComfyClient, type HistoryEntry } from "./client";
import { cancelTargets, failJob, finalizeJob } from "./finalize";
import { checkMemory, knownComfyUrls, resetMemoryForTests } from "./memory";

/**
 * One ComfyUI server (design v29: each user's config names its own). `current` is the prompt it is executing for us:
 * preview events carry no prompt id, and a server runs one prompt at a time.
 */
type Server = {
  ws: WebSocket | null; wsUrl: string | null; connected: boolean; error?: string; retry: number;
  /** When the current socket started connecting; an attempt still pending after CONNECT_MS is abandoned. */
  connectingSince?: number;
  current: string | null;
  /** When a workbench last showed this server's status; an idle server's socket closes after IDLE_MS. */
  wantedAt: number;
  /** Since when its queue has not answered (cleared by the next answer). */
  downSince?: number;
};
type State = {
  servers: Map<string, Server>;
  timer: ReturnType<typeof setInterval> | null; positions: Map<string, number>; samplerDone: Set<string>;
  busy: Set<string>; lastWrite: Map<string, number>; downloadRetries: Map<string, number>;
  previews: Map<string, LivePreview>;
  /** Latest sampler step per job, stamped on ComfyUI's default previews (they carry no step). */
  steps: Map<string, { step: number; total: number }>;
};
const g = globalThis as unknown as { __h3vTracker?: State };
const S = (): State => (g.__h3vTracker ??= { servers: new Map(), timer: null, positions: new Map(), samplerDone: new Set(), busy: new Set(), lastWrite: new Map(), downloadRetries: new Map(), previews: new Map(), steps: new Map() });
const server = (key: string): Server => {
  const servers = S().servers;
  let v = servers.get(key);
  if (!v) servers.set(key, (v = { ws: null, wsUrl: null, connected: false, retry: 0, current: null, wantedAt: 0 }));
  return v;
};
const LOST_MS = 30_000;
/** A server silent this long, with no socket either, has stopped (e.g. killed by systemd-oomd): its jobs fail. */
const DOWN_MS = 60_000;
const STOPPED = "ComfyUI 已停止响应超过 1 分钟（可能因内存不足被系统终止），任务未完成";
const CONNECT_MS = 15_000;
const IDLE_MS = 5 * 60_000;
const MAX_DOWNLOAD_RETRIES = 5;

/** The server a job was sent to; jobs from before per-user ComfyUI went to the one everyone shared (now the template's). */
const jobServer = (job: Job): string => comfyKey(job.comfyUrl ?? repo.templateConfig().comfyUrl);
const jobClient = (job: Job): ComfyClient => comfyClient(jobServer(job));

function close(v: Server): void {
  v.wsUrl = null; // a reconnect already scheduled for this server stands down
  v.ws?.close();
}
export function resetTrackerForTests(): void {
  const s = S();
  if (s.timer) clearInterval(s.timer);
  for (const v of s.servers.values()) close(v);
  g.__h3vTracker = undefined;
  resetMemoryForTests();
}

/** Whether we hold a socket to the ComfyUI at `url` (the workbench shows its user's own), and since when it is silent. */
export function trackerStatus(url: string): { connected: boolean; error?: string; downSince?: number } {
  const v = S().servers.get(comfyKey(url));
  return { connected: !!v?.connected, error: v?.connected ? undefined : v?.error, downSince: v?.downSince };
}
export const queuePosition = (jobId: string): number | null => S().positions.get(jobId) ?? null;

/**
 * Keeps a socket to every server with active jobs, and to `url` (a workbench's ComfyUI) for a while; starts the
 * reconcile timer. Started by whichever request comes first, but the sockets and the timer work for every user's jobs.
 */
export function ensureTracker(url?: string): void {
  if (process.env.H3V_DISABLE_TRACKER === "1") return;
  outsideAuth(() => {
    if (url) server(comfyKey(url)).wantedAt = Date.now();
    for (const key of watched()) watch(key);
    S().timer ??= setInterval(tick, 2000);
  });
}
function watched(): Set<string> {
  const keys = new Set(repo.listActiveJobs().map(jobServer));
  for (const [key, v] of S().servers) if (Date.now() - v.wantedAt < IDLE_MS) keys.add(key);
  return keys;
}
function watch(key: string): void {
  const v = server(key);
  const url = comfyClient(key).wsUrl(repo.getClientId());
  const stuck = !v.connected && Date.now() - (v.connectingSince ?? 0) > CONNECT_MS;
  if (!v.ws || v.wsUrl !== url || stuck) connect(v, key, url);
}
function tick(): void {
  const keep = watched();
  for (const key of keep) watch(key);
  for (const [key, v] of S().servers) if (!keep.has(key) && key) { close(v); S().servers.delete(key); }
  void reconcile().catch(() => undefined);
  void outsideAuth(() => checkMemory([...knownComfyUrls(), ...keep])).catch(() => undefined);
}

function connect(s: Server, key: string, url: string): void {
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
      if (typeof ev.data === "string") handleMessage(JSON.parse(ev.data), key);
      else handleBinary(Buffer.from(ev.data as ArrayBuffer), key);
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
    setTimeout(() => { if (!s.ws && s.wsUrl === url) connect(s, key, url); }, delay);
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

function storePreview(data: Record<string, unknown>, key: string): void {
  const s = S();
  const current = server(key).current;
  const job = current ? repo.getJobByPromptId(current) : undefined;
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
export function handleBinary(buf: Buffer, key = ""): void {
  outsideAuth(() => onBinary(buf, key));
}
function onBinary(buf: Buffer, key: string): void {
  if (buf.length < 8) return;
  const s = S();
  const type = buf.readUInt32BE(0);
  let promptId = server(key).current, mime: string, data: Buffer;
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
/** One socket message from the ComfyUI `key` (the server it came from; tests leave it out). */
export function handleMessage(msg: Msg, key = ""): void {
  outsideAuth(() => onMessage(msg, key));
}
function onMessage(msg: Msg, key: string): void {
  if (msg.type === "kj_preview_override") return storePreview(msg.data ?? {}, key);
  const pid = msg.data?.prompt_id;
  if (typeof pid !== "string") return;
  trackCurrent(server(key), msg.type, pid, msg.data?.node);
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
      void failJob(job, `${String(msg.data?.node_type ?? "")} ${String(msg.data?.exception_message ?? "执行失败")}`.trim().slice(0, 500), jobClient(job));
      break;
    case "execution_interrupted":
      void cancelTargets(job, jobClient(job));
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

function trackCurrent(s: Server, type: string, pid: string, node: unknown): void {
  // A socket that (re)connected mid-run missed execution_start: the prompt's sampler progress tells us instead.
  if (type === "execution_start" || (type === "progress" && !s.current)) s.current = pid;
  else if (s.current === pid && (type === "execution_success" || type === "execution_error" || type === "execution_interrupted" || (type === "executing" && node == null))) s.current = null;
}

/** Fetch history for a job from its server and finish it; network errors leave it for the next reconcile. */
export const settle = (jobId: string, client?: ComfyClient): Promise<void> => outsideAuth(() => settleJob(jobId, client));
async function settleJob(jobId: string, given?: ComfyClient): Promise<void> {
  const s = S();
  if (s.busy.has(jobId)) return;
  s.busy.add(jobId);
  try {
    const job = repo.getJob(jobId);
    if (!job || !repo.isActive(job)) return;
    const client = given ?? jobClient(job);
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

/** Active jobs grouped by the server they were sent to (all on `client` when one is given). */
function byServer(jobs: Job[], client?: ComfyClient): [ComfyClient, Job[]][] {
  const groups = new Map<string, Job[]>();
  for (const j of jobs) {
    const key = client ? "" : jobServer(j);
    groups.set(key, [...(groups.get(key) ?? []), j]);
  }
  return [...groups].map(([key, js]) => [client ?? comfyClient(key), js]);
}

/** Queue positions and finished or lost jobs, server by server; a server that does not answer keeps its jobs as they are. */
export const reconcile = (client?: ComfyClient): Promise<void> => outsideAuth(() => reconcileAll(client));
async function reconcileAll(client?: ComfyClient): Promise<void> {
  const s = S();
  const active = repo.listActiveJobs();
  const ids = new Set(active.map((j) => j.id));
  for (const id of s.positions.keys()) if (!ids.has(id)) s.positions.delete(id);
  for (const [c, jobs] of byServer(active, client)) await reconcileServer(c, jobs);
}
async function reconcileServer(client: ComfyClient, active: Job[]): Promise<void> {
  const s = S();
  const srv = server(comfyKey(client.base));
  let q: { running: string[]; pending: string[] };
  try {
    q = await client.queue();
    srv.downSince = undefined;
  } catch {
    srv.downSince ??= Date.now();
    // A live socket means a busy or slow ComfyUI, not a stopped one.
    if (Date.now() - srv.downSince < DOWN_MS || srv.connected) return;
    for (const job of active) if (!s.busy.has(job.id)) await failJob(job, STOPPED, client);
    return;
  }
  const order = [...q.running, ...q.pending];
  for (const snapshot of active) {
    s.positions.delete(snapshot.id);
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

export async function cancelJob(jobId: string, given?: ComfyClient): Promise<void> {
  const job = repo.getJob(jobId);
  if (!job || !repo.isActive(job)) return;
  const client = given ?? jobClient(job);
  // Ask ComfyUI what is really running (the DB can lag a just-started job), drop it from pending first, then interrupt it.
  let running = job.status === "running";
  try { running = (await client.queue()).running.includes(job.promptId); } catch { /* fall back to DB status */ }
  try { await client.deletePending([job.promptId]); } catch { /* best effort */ }
  if (running) try { await client.interrupt(job.promptId); } catch { /* best effort */ }
  await cancelTargets(job, client);
}

/** 终止全部: the active jobs in the current 查看范围 (an ordinary user's own), or only `ownerId`'s, on each server they were sent to. */
export async function cancelAll(client?: ComfyClient, ownerId?: string): Promise<void> {
  const mine = repo.listActiveJobs().filter((j) => repo.inScope(j.ownerId) && (!ownerId || j.ownerId === ownerId));
  for (const [c, jobs] of byServer(mine, client)) await cancelOn(c, jobs);
}
async function cancelOn(client: ComfyClient, active: Job[]): Promise<void> {
  let running = active.filter((j) => j.status === "running").map((j) => j.promptId);
  try { running = (await client.queue()).running; } catch { /* fall back to DB status */ }
  // Remove every pending prompt before interrupting, so ComfyUI cannot promote our next job in between.
  try { await client.deletePending(active.map((j) => j.promptId)); } catch { /* best effort */ }
  for (const j of active) if (running.includes(j.promptId)) try { await client.interrupt(j.promptId); } catch { /* best effort */ }
  for (const j of active) await cancelTargets(j, client);
}
