#!/usr/bin/env node
/**
 * 员工移动端 end-to-end (2026-10-26). Starts a throwaway `next start` on 127.0.0.1:3197 with a fresh data dir — ComfyUI
 * pointed at a closed port and the tracker off, so nothing reaches the shared GPU — seeds two accounts and content
 * through the API (plus a running job and some history written straight into SQLite), then drives headless Chrome as
 * a 390×844 iPhone: walks the phone flows, checks the results through the API, and screenshots the pages in light and
 * dark. Round 3 (2026-10-27) adds 输出设置, 导出 (order, transition, cancel), 历史版本, 后处理, the 资源包 tools, multi-select,
 * 默认设置 and 管理员配置; 2026-10-28 a take's 工作流 in 历史版本.   pnpm build && node scripts/mobile-e2e.mjs <screenshot dir>
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import Database from "better-sqlite3";

const OUT = path.resolve(process.argv[2] ?? "mobile-e2e-shots");
const PORT = 3197, CDP_PORT = 9334;
const BASE = `http://127.0.0.1:${PORT}`, INSECURE = `http://mobile.test:${PORT}`;
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const data = fs.mkdtempSync(path.join(os.tmpdir(), "h3v-m-e2e-"));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "h3v-m-chrome-"));
fs.mkdirSync(OUT, { recursive: true });
const kids = [];
const failures = [];
const check = (name, ok) => { if (!ok) failures.push(name); console.log(`${ok ? "✓" : "✗"} ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ff = (...args) => execFileSync("ffmpeg", ["-y", "-v", "error", ...args]);
process.on("exit", () => {
  for (const k of kids) { try { k.kill("SIGKILL"); } catch { /* gone */ } }
  // Killed processes may still be writing (Chrome's cache): retry instead of throwing on the way out.
  for (const dir of [data, profile]) {
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { console.error(`left behind: ${dir} (${e.code})`); }
  }
});
process.on("SIGINT", () => process.exit(130));

// ── the instance ──
kids.push(spawn("./node_modules/.bin/next", ["start", "-H", "127.0.0.1", "-p", String(PORT)], {
  env: { ...process.env, H3V_DATA_DIR: data, COMFY_URL: "http://127.0.0.1:9", H3V_DISABLE_TRACKER: "1", LLM_API_KEY: "", LLM_BASE_URL: "", LLM_MODEL: "" },
  stdio: ["ignore", "ignore", "inherit"],
}));
for (let i = 0; ; i++) {
  try { if ((await fetch(`${BASE}/api/auth/me`)).status < 500) break; } catch { /* starting */ }
  if (i > 120) throw new Error("server did not start");
  await sleep(500);
}
async function api(method, url, body, cookie) {
  const res = await fetch(BASE + url, { method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null), cookie: res.headers.get("set-cookie")?.split(";")[0] ?? null };
}
const upload = async (file, filename, cookie) => (await fetch(`${BASE}/api/uploads?filename=${encodeURIComponent(filename)}`, { method: "POST", body: fs.readFileSync(file), headers: { cookie } })).json();

// ── accounts: the first admin, and 苏晴 (an ordinary user, temporary password changed) ──
const A = (await api("POST", "/api/auth/setup", { name: "管理员", email: "admin@e2e.local", password: "admin-pass-123" })).cookie;
const made = await api("POST", "/api/admin/users", { name: "苏晴", email: "su@e2e.local", role: "user", quotaVideoSec: 300, quotaImages: 200, method: "pwd" }, A);
const suId = made.body.user.id;
const U = (await api("POST", "/api/auth/login", { email: "su@e2e.local", password: made.body.tempPassword })).cookie;
check("accounts: admin and 苏晴", !!A && !!U && (await api("POST", "/api/auth/password", { next: "su-pass-12345" }, U)).status === 200);

// ── content, through the API as 苏晴 ──
const media = path.join(data, "e2e-media");
fs.mkdirSync(media);
ff("-f", "lavfi", "-i", "testsrc=size=640x360:duration=1", "-frames:v", "1", path.join(media, "a.png"));
ff("-f", "lavfi", "-i", "smptebars=size=360x640:duration=1", "-frames:v", "1", path.join(media, "b.png"));
ff("-f", "lavfi", "-i", "sine=frequency=330:duration=6", path.join(media, "v.wav"));
ff("-f", "lavfi", "-i", "testsrc=size=1280x720:rate=24:duration=5", "-f", "lavfi", "-i", "sine=frequency=440:duration=5", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path.join(media, "take.mp4"));
// A long take keeps an export running long enough to be cancelled from 任务.
ff("-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24:duration=300", "-f", "lavfi", "-i", "sine=frequency=550:duration=300", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path.join(media, "long.mp4"));
const pack = (await api("POST", "/api/packs", { name: "角色 · 阿离" }, U)).body.pack;
await api("PATCH", `/api/packs/${pack.id}`, { description: "主角形象与配音" }, U);
const ups = [await upload(path.join(media, "a.png"), "阿离_正面立绘.png", U), await upload(path.join(media, "b.png"), "黑伞.png", U)];
const [imgA, imgB] = (await api("POST", `/api/packs/${pack.id}/resources`, { uploads: ups }, U)).body.resources;
const vo = (await api("POST", `/api/packs/${pack.id}/voices`, { ...(await upload(path.join(media, "v.wav"), "v.wav", U)), name: "阿离 · 清冷女声", desc: "二十出头的女性，声音清冷偏低，带一点气声" }, U)).body.resource;
const { video, segment: s1 } = (await api("POST", "/api/videos", undefined, U)).body;
await api("PATCH", `/api/videos/${video.id}`, { name: "雨夜追踪 · 预告片", packIds: [pack.id] }, U);
await api("PATCH", `/api/segments/${s1.id}`, { name: "城市俯瞰", mode: "text", prompt: "雨夜城市航拍，镜头缓慢下压穿过霓虹招牌" }, U);
const newSeg = async () => (await api("POST", `/api/videos/${video.id}/segments`, undefined, U)).body.segment;
const s2 = await newSeg(), s3 = await newSeg(), s4 = await newSeg();
const prompt2 = "@1 撑着 @2 回头，压低声音说：“别回头。”";
await api("PATCH", `/api/segments/${s2.id}`, { name: "回头特写", mode: "ref", refs: [imgA.id, imgB.id], refVoice: { [imgA.id]: vo.id }, prompt: prompt2 }, U);
await api("PATCH", `/api/segments/${s2.id}`, { rewriteText: "subject_definitions:\n<Subject 1>: the woman from <Picture 1>.\n\ndetailed_description:\n[Shot 1] <Subject 1> turns back and whispers: “别回头。”" }, U);
await api("PATCH", `/api/segments/${s2.id}`, { rewriteUse: "rw" }, U);
await api("PATCH", `/api/segments/${s3.id}`, { name: "巷口追逐", mode: "frames", firstRes: imgA.id, prompt: "阿离奔入巷口" }, U);
await api("PATCH", `/api/segments/${s4.id}`, { name: "片尾标题", mode: "text", prompt: "黑底，雨滴汇成片名", durationSec: 10 }, U);
// Round 3: a second video with two finished segments (清晨街道 has two takes) for 输出设置 / 导出 / 历史版本 / 后处理.
const { video: video2, segment: t1 } = (await api("POST", "/api/videos", undefined, U)).body;
await api("PATCH", `/api/videos/${video2.id}`, { name: "城市漫游 · 短片" }, U);
await api("PATCH", `/api/segments/${t1.id}`, { name: "清晨街道", mode: "text", prompt: "清晨空旷街道，薄雾" }, U);
const t2 = (await api("POST", `/api/videos/${video2.id}/segments`, undefined, U)).body.segment;
await api("PATCH", `/api/segments/${t2.id}`, { name: "车流", mode: "text", prompt: "白天车流延时" }, U);

// ── what only ComfyUI could make, written straight into SQLite: a take, a running job, history, usage ──
const now = Date.now();
fs.mkdirSync(path.join(data, "files/e2e"), { recursive: true });
fs.copyFileSync(path.join(media, "take.mp4"), path.join(data, "files/e2e/take.mp4"));
ff("-ss", "1", "-i", path.join(media, "take.mp4"), "-frames:v", "1", "-vf", "scale=480:-2", path.join(data, "files/e2e/take.jpg"));
const db = new Database(path.join(data, "app.sqlite"));
// 720P at 16:9 is 1280×720 (src/lib/dims.ts); "m0|r0": no Motion, no Refine (segSig).
db.prepare("UPDATE segments SET status='done', output_file='files/e2e/take.mp4', thumb='files/e2e/take.jpg', gen_dims='1280×720', gen_sig='m0|r0', gen_fps=24 WHERE id=?").run(s1.id);
const job = db.prepare("INSERT INTO jobs (id, kind, target_id, prompt_id, status, progress, sampler_node, workflow_name, label, where_label, remote_inputs, meta, error, created_at, started_at, finished_at, owner_id, comfy_url) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
job.run("jb_e2e_run", "segment", s3.id, "p-run", "running", 40, null, "H3 · 首尾帧生视频", "巷口追逐", "雨夜追踪", "[]", JSON.stringify({ durationSec: 5, mode: "frames" }), null, now - 60_000, now - 50_000, null, suId, null);
job.run("jb_e2e_err", "segment", s4.id, "p-err", "error", 0, null, "H3 · 文生视频", "片尾标题", "雨夜追踪", "[]", "{}", "ComfyUI 节点超时", now - 3_600_000, now - 3_500_000, now - 1_800_000, suId, null);
job.run("jb_e2e_ok", "segment", s1.id, "p-ok", "success", 100, null, "H3 · 文生视频", "城市俯瞰", "雨夜追踪", "[]", JSON.stringify({ durationSec: 5 }), null, now - 7_300_000, now - 7_250_000, now - 7_200_000, suId, null);
db.prepare("UPDATE segments SET status='running', job_id='jb_e2e_run' WHERE id=?").run(s3.id);
db.prepare("UPDATE segments SET status='failed', error='ComfyUI 节点超时' WHERE id=?").run(s4.id);
// 286 s used + 5 s held by the running job: 9 s left, so the 10 s segment is over quota.
db.prepare("INSERT INTO usage (id, user_id, job_id, kind, amount, created_at) VALUES (?,?,?,?,?,?)").run("ug_e2e", suId, "jb_e2e_ok", "video", 286, now - 60_000);
// Round 3: 清晨街道 has v1 (no signature) and v2 (picked; its signature differs from the segment now → 已修改); 车流 one take.
fs.copyFileSync(path.join(media, "long.mp4"), path.join(data, "files/e2e/long.mp4"));
const take = db.prepare("INSERT INTO segment_takes (id, segment_id, job_id, file, thumb, prompt, mode, model, duration_sec, gen_ratio, gen_res, gen_dims, gen_sig, seed, created_at, post, source_take_id, base_dims, fps, sent_prompt, param_sig) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
take.run("tk_e2e_v1", t1.id, null, "files/e2e/long.mp4", "files/e2e/take.jpg", "清晨空旷街道", "text", "fast", 5, "16:9", "720P", "1280×720", "m0|r0", 1, now - 86_400_000, null, null, null, 24, null, null);
take.run("tk_e2e_v2", t1.id, null, "files/e2e/long.mp4", "files/e2e/take.jpg", "清晨空旷街道，薄雾", "text", "fast", 5, "16:9", "720P", "1280×720", "m0|r0", 2, now - 3_600_000, null, null, null, 24, null, "[\"an older prompt\"]");
take.run("tk_e2e_c1", t2.id, null, "files/e2e/take.mp4", "files/e2e/take.jpg", "白天车流延时", "text", "fast", 5, "16:9", "720P", "1280×720", "m0|r0", 3, now - 3_600_000, null, null, null, 24, null, null);
const pick = db.prepare("UPDATE segments SET status='done', take_id=?, output_file=?, thumb='files/e2e/take.jpg', gen_dims='1280×720', gen_sig='m0|r0', gen_fps=24 WHERE id=?");
// 工作流 (2026-10-28): v2 names its workflow and keeps the graph that made it; v1 predates both.
const GRAPH = { sample: { class_type: "KSampler", inputs: { seed: 2, steps: 8 } } };
db.prepare("UPDATE segment_takes SET workflow_name='H3 · 文生视频 · Fast · FastH3 V2', recipe='Fast · FastH3 V2 · VSA + comfy kitchen attention · 8 步 res_multistep', workflow_graph='jb_e2e_v2' WHERE id='tk_e2e_v2'").run();
db.prepare("INSERT INTO workflow_graphs (job_id, graph, created_at) VALUES (?,?,?)").run("jb_e2e_v2", zlib.gzipSync(JSON.stringify(GRAPH)), now);
pick.run("tk_e2e_v2", "files/e2e/long.mp4", t1.id);
pick.run("tk_e2e_c1", "files/e2e/take.mp4", t2.id);
// A second job of 苏晴's, so 全部终止 shows (it needs two); an image, so it holds no video seconds.
job.run("jb_e2e_q2", "image", "rs_e2e_none", "p-q2", "queued", 0, null, "Qwen Image 2.1 · 文生图", "雨夜街口.png", "角色 · 阿离", "[]", "{}", null, now - 30_000, null, null, suId, null);
db.close();

// ── headless Chrome over CDP ──
kids.push(spawn(CHROME, ["--headless=new", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--host-resolver-rules=MAP mobile.test 127.0.0.1",
  // Never the system proxy: it would get mobile.test (and its traffic is limited).
  "--no-proxy-server", "about:blank"], { stdio: "ignore" }));
let wsUrl = null;
for (let i = 0; !wsUrl; i++) {
  try { wsUrl = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null; } catch { /* starting */ }
  if (!wsUrl) { if (i > 80) throw new Error("chrome did not start"); await sleep(250); }
}
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const waiting = new Map();
/** The page's last console errors and toasts, printed when a step cannot go on. */
const logs = [];
let genPosts = 0;
/** Requests the page sent (method, path, JSON body): what a tap asked the server for. */
const reqs = [];
const lastReq = (method, re) => reqs.findLast((r) => r.method === method && re.test(r.path));
/** Page-data requests (Next's ?_rsc=): a tap inside the phone app must not need one (2026-10-27). */
let rscFetches = 0;
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Network.requestWillBeSent" && /[?&]_rsc=/.test(msg.params.request.url)) rscFetches++;
  if (msg.method === "Network.requestWillBeSent" && msg.params.request.url.includes("/api/")) {
    const rq = msg.params.request;
    let body = null;
    try { body = rq.postData ? JSON.parse(rq.postData) : null; } catch { /* not JSON */ }
    reqs.push({ method: rq.method, path: new URL(rq.url).pathname, body });
  }
  if (msg.method === "Network.requestWillBeSent" && msg.params.request.method === "POST" && /\/api\/segments\/[^/]+\/generate$/.test(new URL(msg.params.request.url).pathname)) genPosts++;
  if (msg.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(msg.params.type)) logs.push(`console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`);
  if (msg.method === "Runtime.exceptionThrown") logs.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
  if (logs.length > 30) logs.shift();
  const w = msg.id && waiting.get(msg.id);
  if (!w) return;
  waiting.delete(msg.id);
  if (msg.error) w.reject(new Error(msg.error.message));
  else w.resolve(msg.result);
});
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
await cdp("Page.enable");
await cdp("Runtime.enable");
await cdp("Network.enable");
// On macOS, headless Chrome's getUserMedia waits on the system microphone permission even with the fake-device flags.
// The microphone is a 220 Hz tone from WebAudio instead; MediaRecorder, the waveform, the upload and the WAV
// conversion are the real ones. Plain HTTP has no mediaDevices at all, so the fallback check is unaffected.
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(); const o = c.createOscillator(); o.frequency.value = 220; const d = c.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream; };` });
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `new MutationObserver(() => { const t = document.querySelector("[role=status]")?.textContent; if (t && t !== window.__lastToast) { window.__lastToast = t; (window.__toasts ??= []).push(t); } }).observe(document, { subtree: true, childList: true, characterData: true });` });
const phone = async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp("Network.setUserAgentOverride", { userAgent: IPHONE });
};
const desktop = async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp("Network.setUserAgentOverride", { userAgent: MAC });
};
const signIn = async (cookie, url = BASE) => {
  await cdp("Network.clearBrowserCookies");
  const [name, ...rest] = cookie.split("=");
  await cdp("Network.setCookie", { name, value: rest.join("="), url });
};
const js = async (expr) => {
  const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const until = async (expr, ms = 10_000) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(150)) if (await js(`!!(${expr})`).catch(() => false)) return true;
  return false;
};
const open = async (url) => {
  await cdp("Page.navigate", { url });
  await until(`document.readyState === "complete" && !document.body.innerText.includes("正在连接")`, 20_000);
  await sleep(700);
};
const has = (text) => js(`document.body.innerText.includes(${JSON.stringify(text)})`);
const cardHas = (text) => js(`[...document.querySelectorAll(".m-card")].some((e) => e.textContent.includes(${JSON.stringify(text)}))`);
const sheetOpen = () => js(`!!document.querySelector("[role=dialog]")`);
/** Where the last visible control whose aria-label or text is `label` (else contains it) is, scrolled into view. */
async function locate(label, exact = false) {
  return js(`(() => {
    const want = ${JSON.stringify(label)};
    const els = [...document.querySelectorAll("button,[role=button],[role=switch],[role=checkbox],a,input,textarea")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height; });
    const name = (e) => e.getAttribute("aria-label") ?? e.textContent.trim();
    const el = els.findLast((e) => name(e) === want || e.textContent.trim() === want) ?? (${exact} ? null : els.findLast((e) => name(e).includes(want)));
    if (!el) return null;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
}
const click = async (at) => { for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 }); };
/** Quick taps, `gap` ms apart, on the controls labelled `labels` (the same one twice for a double tap). */
async function taps(labels, gap = 30) {
  const at = [];
  for (const l of labels) at.push(await locate(l));
  for (const a of at) { await click(a); await sleep(gap); }
  await sleep(450);
}
/** A real (trusted) tap on the last visible control whose aria-label or text is `label` (else contains it). */
async function tap(label, exact = false) {
  const at = await locate(label, exact);
  if (!at) {
    const page = await js(`location.href + " | " + document.body.innerText.replace(/\\s+/g, " ").slice(0, 300)`).catch((e) => String(e));
    throw new Error(`nothing to tap: 「${label}」\n  page: ${page}\n  toasts: ${JSON.stringify(await js("window.__toasts ?? []").catch(() => []))}\n  ${logs.slice(-8).join("\n  ")}`);
  }
  await click(at);
  await sleep(450);
}
/** Replaces the text of the field labelled `label`, typing it (trusted input events). */
async function type(label, text) {
  await tap(label, true);
  await js("document.activeElement.select?.()");
  await cdp("Input.insertText", { text });
  await sleep(250);
}
/** Picks `value` in the select labelled `label`, as choosing it from the native list does (a change event). */
async function choose(label, value) {
  await js(`(() => {
    const s = document.querySelector(${JSON.stringify(`select[aria-label="${label}"]`)});
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, ${JSON.stringify(value)});
    s.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await sleep(300);
}
/** Gives the file input matching `selector` a file, as picking one would (fires change). */
async function setFile(selector, file) {
  const { root } = await cdp("DOM.getDocument", { depth: -1 });
  const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector });
  await cdp("DOM.setFileInputFiles", { nodeId, files: [file] });
}
const shot = async (name) => fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).data, "base64"));
const state = async (cookie = U) => (await api("GET", "/api/state", undefined, cookie)).body;
const seg = async (id) => (await state()).segments.find((s) => s.id === id);

// ── 视频 ──
await phone();
await signIn(U);
await open(`${BASE}/`);
check("a phone opening / lands on /mobile", (await js("location.pathname")) === "/mobile");
await shot("light-01-videos");
const videosBefore = (await state()).videos.length;
await tap("新建视频");
await until(`/^\\/mobile\\/v\\/[^/]+$/.test(location.pathname)`);
check("「+」 makes a video and opens it", (await state()).videos.length === videosBefore + 1);
await shot("light-02-new-video");

// Moving around the app is instant: no page data from the server for a tap (2026-10-27).
await open(`${BASE}/mobile`);
rscFetches = 0;
await tap("雨夜追踪 · 预告片");
await until(`location.pathname === "/mobile/v/${video.id}"`);
await tap("城市俯瞰");
await until(`location.pathname === "/mobile/v/${video.id}/s/${s1.id}"`);
await js("history.back()");
await until(`location.pathname === "/mobile/v/${video.id}"`);
await tap("视频", true);
await until(`location.pathname === "/mobile"`);
await tap("资源包", true);
await until(`location.pathname === "/mobile/packs"`);
await tap("任务"); // its badge is part of the label
await until(`location.pathname === "/mobile/tasks"`);
await sleep(500);
check(`taps between pages fetch no page data from the server (${rscFetches})`, rscFetches === 0);
await open(`${BASE}/mobile/v/${video.id}`);
await shot("light-03-video");
await tap("导出");
await shot("light-04-export-sheet");
check("导出拼接 checks the finished take; the rest cannot be exported", (await has("开始导出 · 0:05")) && (await has("未完成 · 不可导出")) && (await has("生成中 · 不可导出")));
await tap("开始导出");
for (let i = 0; i < 60 && !(await state()).exports.some((e) => e.status === "done"); i++) await sleep(500);
check("导出 runs and finishes", (await state()).exports.some((e) => e.videoId === video.id && e.status === "done"));
await tap("视频操作");
await shot("light-05-video-more");
await tap("关联资源包", true);
await shot("light-06-link");
await js("history.back()");
await sleep(600);
check("the back gesture closes a sheet and stays on the page", (await js("location.pathname")) === `/mobile/v/${video.id}` && !(await sheetOpen()));

// ── 片段 ──
await open(`${BASE}/mobile/v/${video.id}/s/${s1.id}`);
await shot("light-07-seg-done");
await open(`${BASE}/mobile/v/${video.id}/s/${s3.id}`);
await shot("light-08-seg-running");
check("a generating segment is locked, with 终止", (await has("参数已锁定")) && (await has("终止")));
await open(`${BASE}/mobile/v/${video.id}/s/${s4.id}`);
await shot("light-09-seg-failed-over-quota");
check("over quota: 申请额度 replaces 生成", (await has("额度不足 · 本月剩余 9 秒")) && (await has("申请额度")));

await open(`${BASE}/mobile/v/${video.id}/s/${s2.id}`);
await shot("light-10-seg-ref");
check("引用: materials, the 音色 bar and the binding summary", (await has("引用素材")) && (await has("清冷女声")) && (await has("音色绑定")));
await type("提示词原文", "@1 撑着 @2 慢慢回头，压低声音说：“别回头。”");
await js("document.activeElement.blur()");
await sleep(1500);
check("editing the 原文 marks the 改写稿 stale", await has("原文已修改"));
await tap("生成", true);
await until(`document.body.innerText.includes("直接生成会用旧的改写稿")`, 6000);
await shot("light-11-stale-sheet");
const jobsBefore = (await state()).jobs.length;
await tap("改用原文生成");
await sleep(3000);
check("生成 with ComfyUI unreachable fails cleanly and queues nothing", (await state()).jobs.length === jobsBefore);
await shot("light-12-generate-error");

// Polling must not overwrite a field being typed in (Review Focus 4).
await tap("提示词原文", true);
await js("document.activeElement.select()");
await cdp("Input.insertText", { text: "本地正在输入" });
await api("PATCH", `/api/segments/${s2.id}`, { prompt: "服务器改的" }, U);
await sleep(6000);
check("a field being typed in survives the polls", (await js(`document.querySelector('[aria-label="提示词原文"]').value`)) === "本地正在输入");
await js("document.activeElement.blur()");
await sleep(1200);
check("…and is saved when typing stops", (await seg(s2.id)).prompt === "本地正在输入");
await api("PATCH", `/api/segments/${s2.id}`, { prompt: prompt2 }, U);

// Closures 01 and 06: remove a material, then 撤销.
await open(`${BASE}/mobile/v/${video.id}/s/${s2.id}`);
await tap("移除 @2");
await sleep(900);
const cut = await seg(s2.id);
check("移除 @2 drops it and its @2 from the prompt", JSON.stringify(cut.refs) === JSON.stringify([imgA.id]) && !cut.prompt.includes("@2"));
await shot("light-13-removed-undo-toast");
await tap("撤销");
await sleep(1200);
const restored = await seg(s2.id);
check("撤销 puts the material, the prompt and the 音色 back", JSON.stringify(restored.refs) === JSON.stringify([imgA.id, imgB.id]) && restored.prompt === prompt2 && restored.refVoice[imgA.id] === vo.id);

// Closure 04: 选择音色 → 录制新音色 (secure context, fake microphone) → saved as WAV and bound.
await tap("清冷女声", true);
await until(`document.body.innerText.includes("本片段的音频引用")`);
await shot("light-14-voice-sheet");
await tap("录制", true);
await until(`document.body.innerText.includes("用自然的语气朗读这句话")`);
await shot("light-15-record-idle");
await tap("开始录制");
await sleep(4200);
await shot("light-16-recording");
await tap("停止");
await until(`document.body.innerText.includes("已录")`);
await js("history.back()");
await sleep(700);
check("the back gesture with an unsaved recording asks first", await has("这段录音还没保存"));
await shot("light-17-record-ask");
await tap("继续编辑");
await type("音色名称", "阿离 · 录音测试");
await type("音色描述", "二十出头的女性，声音清冷偏低，带一点气声");
await tap("保存并使用");
for (let i = 0; i < 40 && !(await state()).resources.some((r) => r.name === "阿离 · 录音测试"); i++) await sleep(300);
await sleep(800);
const recVoice = (await state()).resources.find((r) => r.name === "阿离 · 录音测试");
check("a recording becomes a WAV 音色 with the line as its words, bound to the picture",
  !!recVoice && recVoice.file.endsWith(".wav") && recVoice.meta.text === "夜色压低了整座城市，雨声把所有脚步都藏了起来。" && (await seg(s2.id)).refVoice[imgA.id] === recVoice.id);

// Closure 06 / Review Focus 3: 删除 hides at once; 撤销 keeps it; leaving within 4.5 s still deletes.
await open(`${BASE}/mobile/v/${video.id}/s/${s4.id}`);
await tap("片段操作");
await tap("删除片段");
await tap("再点一次确认删除");
await until(`location.pathname === "/mobile/v/${video.id}"`);
await sleep(500);
check("删除 hides the segment at once", !(await cardHas("片尾标题")));
await shot("light-18-deleted-undo");
await tap("撤销");
await sleep(5500);
check("撤销 keeps the segment", !!(await seg(s4.id)) && (await cardHas("片尾标题")));
await open(`${BASE}/mobile/v/${video.id}/s/${s4.id}`);
await tap("片段操作");
await tap("删除片段");
await tap("再点一次确认删除");
await sleep(300);
await open(`${BASE}/mobile/me`); // a full page load: pagehide sends the waiting DELETE
await sleep(1000);
check("leaving the page within 4.5 s still deletes it", !(await seg(s4.id)));

// ── 我的 · 申请额度 → 后台 approves ──
await shot("light-19-me");
await tap("申请增加额度");
await type("申请说明", "预告片还差 2 个片段");
await shot("light-20-quota-sheet");
await tap("提交申请");
await sleep(1000);
check("申请额度 is recorded and shown as pending", (await state()).quotaRequest?.status === "pending" && (await has("已申请 · 等待管理员处理")));
await desktop();
await signIn(A);
await open(`${BASE}/admin/users`);
check("后台 · 用户管理 lists the pending request", await has("额度申请 · 待处理 1"));
await shot("desktop-admin-quota");
await tap("批准", true);
await sleep(1200);
check("批准 sets the quota to current + 60 s", (await api("GET", "/api/admin/users", undefined, A)).body.users.find((x) => x.user.id === suId).user.quotaVideoSec === 360);
await open(`${BASE}/`);
await shot("desktop-workbench");
check("a computer stays on the desktop workbench", (await js("location.pathname")) === "/");
// 工作流 (2026-10-28) on the desktop: 历史片段 names v2's workflow; its take view offers the graph.
await signIn(U);
await open(`${BASE}/?v=video&id=${video2.id}&seg=${t1.id}`);
await tap("历史 2");
await until(`document.body.innerText.includes("历史片段 ·")`);
const histWf = await has("工作流 · H3 · 文生视频 · Fast · FastH3 V2");
await js(`document.querySelector('button[title="查看 v2"]').click()`);
await until(`document.body.innerText.includes("工作流 JSON")`);
await shot("desktop-hist-workflow");
check("desktop 历史片段: v2 names its workflow and recipe; 工作流 JSON downloads it", histWf && (await has("Fast · FastH3 V2 · VSA + comfy kitchen attention · 8 步 res_multistep"))
  && (await js(`[...document.querySelectorAll("a")].find((a) => a.textContent.includes("工作流 JSON"))?.getAttribute("href")`)) === "/api/takes/tk_e2e_v2/workflow");
await phone();
await signIn(U);
await open(`${BASE}/mobile/me`);
check("我的 shows the approval", await has("管理员已批准 · 视频额度调整为 360 秒"));

// ── 任务, 资源包 ──
await open(`${BASE}/mobile/tasks`);
await shot("light-21-tasks");
check("任务: the running segment, then 最近 with the export and the failure", (await has("巷口追逐")) && (await has("导出完成")) && (await has("ComfyUI 节点超时")));
await open(`${BASE}/mobile/packs`);
await shot("light-22-packs");
await open(`${BASE}/mobile/packs/${pack.id}`);
await shot("light-23-pack");
await tap("添加", true);
await shot("light-24-upload-sheet");
await js("history.back()");
await sleep(500);
await tap("阿离_正面立绘");
await shot("light-25-preview");
check("素材预览 shows where it is used", (await has("被引用于")) && (await has("引用 @1")));
await type("素材名称", "阿离_正面");
await js("document.activeElement.blur()");
await sleep(1200);
check("rename from 素材预览", (await state()).resources.find((r) => r.id === imgA.id).name === "阿离_正面");

// Review Focus 1: over plain HTTP (not a secure context) 录制音色 offers the system recorder instead.
await signIn(U, INSECURE);
await open(`${INSECURE}/mobile/packs/${pack.id}`);
await tap("添加", true);
await tap("录制音色");
check("over plain HTTP 录制音色 offers the system recorder", (await has("当前连接不是 HTTPS")) && (await has("用系统录音 / 选择录音文件")) && !(await js(`!!document.querySelector('[aria-label="开始录制"]')`)));
await shot("light-26-record-http-fallback");

// ── final review: double taps, fast taps, removing a material while the prompt keeps focus ──
await signIn(U);
await open(`${BASE}/mobile`);
const vBefore = (await state()).videos.length;
await taps(["新建视频", "新建视频"], 0);
await until(`/^\\/mobile\\/v\\/[^/]+$/.test(location.pathname)`);
await sleep(1500);
check("a double tap on 「+」 makes one video", (await state()).videos.length === vBefore + 1);
await open(`${BASE}/mobile/v/${video.id}/s/${s1.id}`);
genPosts = 0;
await taps(["重新生成", "重新生成"], 0);
await sleep(2500);
check(`a double tap on 生成 submits once (${genPosts})`, genPosts === 1);
const s5 = await newSeg();
await api("PATCH", `/api/segments/${s5.id}`, { name: "快速选择", mode: "ref" }, U);
await open(`${BASE}/mobile/v/${video.id}/s/${s5.id}`);
await tap("添加素材");
await taps(["阿离_正面", "黑伞"], 0); // 阿离_正面立绘 was renamed in 素材预览 above
await sleep(1500);
check("two fast taps in the picker add both materials", JSON.stringify((await seg(s5.id)).refs) === JSON.stringify([imgA.id, imgB.id]));
await js("history.back()");
await api("PATCH", `/api/segments/${s5.id}`, { prompt: "@1 看向 @2" }, U);
await open(`${BASE}/mobile/v/${video.id}/s/${s5.id}`);
// iOS keeps the keyboard up when a button is tapped: focus stays in the prompt while 移除 @1 runs.
await tap("提示词原文", true);
await js(`(() => { const t = document.querySelector('[aria-label="提示词原文"]'); t.setSelectionRange(t.value.length, t.value.length); document.querySelector('[aria-label="移除 @1"]').click(); })()`);
await sleep(1500);
await cdp("Input.insertText", { text: "，雨夜" });
await sleep(2000);
const kept = (await seg(s5.id)).prompt;
check("removing @1 while typing keeps the renumbered prompt", kept === "看向 @1，雨夜");

// ── round 3 (2026-10-27) ──
await signIn(U);
// 输出设置 (closures 02 / 04) and 已修改 by the take's parameters.
await open(`${BASE}/mobile/v/${video2.id}`);
await shot("light-30-video2");
check("已修改: a take generated from other parameters is marked", await cardHas("已完成 · 已修改"));
await tap("16:9 · 720P");
await until(`document.body.innerText.includes("输出设置")`);
await tap("21:9");
await sleep(1200);
check("输出设置: a ratio is saved at once", (await state()).videos.find((v) => v.id === video2.id).ratio === "21:9");
check("…and the finished segments that no longer match are counted with their seconds", (await has("2 个已完成片段与当前设置不一致")) && (await has("按当前设置重新生成 2 个 · 需 10 秒")));
await shot("light-31-spec");
await tap("高级设置 · Motion / Refine");
await shot("light-31b-spec-advanced");
await tap("16:9");
await sleep(1200);
check("…and back", (await state()).videos.find((v) => v.id === video2.id).ratio === "16:9");
// Final review: quick taps on a stepper each count (each one builds on the last, not on the last poll).
await tap("Refine 精修放大");
await sleep(1200);
await taps(["增加精修步数", "增加精修步数", "增加精修步数"], 0);
await sleep(2000);
check("three quick taps on 精修步数 + add three", (await state()).videos.find((v) => v.id === video2.id).refine.steps === 7);
await tap("Refine 精修放大");
await sleep(1200);
await js("history.back()");
await sleep(500);

// 历史版本 (design 17).
await open(`${BASE}/mobile/v/${video2.id}/s/${t1.id}`);
check("the segment shows 历史版本 with the take in use and 已修改", (await has("历史版本 · 2 个")) && (await has("拼接用 v2")) && (await has("已修改 · 未重新生成")));
await tap("历史版本 · 2 个");
await shot("light-32-hist");
const graphHref = await js(`[...document.querySelectorAll("a")].find((a) => a.textContent === "JSON")?.getAttribute("href") ?? null`);
const dl = graphHref && await fetch(BASE + graphHref, { headers: { cookie: U } });
check("历史版本: v2 names its workflow and downloads its graph; v1 has none", (await has("工作流 · H3 · 文生视频 · Fast · FastH3 V2"))
  && (await js(`document.body.innerText.split("工作流 · ").length`)) === 2 && graphHref === "/api/takes/tk_e2e_v2/workflow"
  && dl?.status === 200 && JSON.stringify(await dl.json()) === JSON.stringify(GRAPH) && /attachment/.test(dl.headers.get("content-disposition") ?? ""));
await tap("用于拼接");
await sleep(1200);
check("用于拼接 picks v1", (await seg(t1.id)).takeId === "tk_e2e_v1" && lastReq("POST", /\/take$/)?.body?.takeId === "tk_e2e_v1");
await js("history.back()");
await sleep(500);
await tap("改写模型与指令");
await shot("light-33-rwopt");
check("改写选项: models and 复制改写指令", (await has("改写模型")) && (await has("复制改写指令")));
await js("history.back()");
await sleep(500);

// 导出 (design 16): order and transition reach the server; a running export can be cancelled from 任务.
await open(`${BASE}/mobile/v/${video2.id}`);
await tap("导出");
await until(`document.body.innerText.includes("片段转场")`);
await js(`[...document.querySelectorAll('[role=dialog] [role=checkbox]')].find((e) => e.textContent.includes("车流")).parentElement.querySelector('[aria-label="前移"]').click()`);
await sleep(300);
await tap("淡入淡出");
await shot("light-34-export-order");
await tap("开始导出");
await sleep(1500);
const ex = lastReq("POST", /\/export$/)?.body;
check("导出 sends the chosen order and transition", JSON.stringify(ex?.segmentIds) === JSON.stringify([t2.id, t1.id]) && ex?.transition === "fade");
await open(`${BASE}/mobile/tasks`);
await shot("light-35-tasks-export");
if ((await state()).exports.some((e) => e.videoId === video2.id && e.status === "running")) {
  await tap("取消", true);
  await tap("确认取消");
  await sleep(1500);
  const exAfter = (await state()).exports.filter((e) => e.videoId === video2.id);
  const ok = exAfter.some((e) => e.error === "已取消");
  if (!ok) console.log("  export cancel:", JSON.stringify(exAfter), JSON.stringify(reqs.filter((r) => r.path.includes("/exports/"))), JSON.stringify(await js("window.__toasts ?? []")));
  check("取消 stops the export", ok);
} else check("取消 stops the export (it finished before it could be cancelled)", false);

// 后处理 · SeedVR2 (design 19).
await open(`${BASE}/mobile/v/${video2.id}`);
await tap("视频操作");
await tap("后处理 · SeedVR2 超分");
await tap("全选");
await shot("light-36-post");
await tap("放大 2 个片段");
await sleep(1500);
const po = lastReq("POST", /\/post$/)?.body;
check("后处理 sends both segments, SeedVR2 at the default scale, no 插帧", po?.segmentIds?.length === 2 && po?.interp === false && po?.sv?.scale === 1.5);
await js("history.back()");
await sleep(500);

// 资源包: tools, 新建资源包, sources, 选择多个.
await open(`${BASE}/mobile/packs`);
check("资源包: the tools, without FaceSwap while 功能 is off", (await has("AI 生成图片")) && (await has("AI 设计音色")) && !(await has("FaceSwap")));
await shot("light-37-packs-tools");
await tap("新建资源包");
await type("资源包名称", "角色 · 阿离");
check("新建资源包 refuses a name already used", await has("已有同名资源包"));
await type("资源包名称", "道具");
await tap("创建资源包");
await until(`/^\\/mobile\\/packs\\/[^/]+$/.test(location.pathname)`);
await until(`document.body.innerText.includes("上传音色文件")`);
check("…a new pack opens 添加 with six ways in", (await has("从相册选择")) && (await has("AI 设计音色")) && (await has("AI 生成图片")));
await shot("light-38-add-sheet");
await js("history.back()");
await sleep(400);
const props = (await state()).packs.find((p) => p.name === "道具");
const upTo = async (name, source) => api("POST", `/api/packs/${props.id}/resources`, { uploads: [{ ...(await upload(path.join(media, "a.png"), name, U)), ...(source ? { source } : {}) }] }, U);
await upTo("道具_一.png"); await upTo("道具_二.png"); await upTo("道具_三.png", "camera");
await open(`${BASE}/mobile/packs/${props.id}`);
check("来源 chips when a pack holds more than one source", (await has("全部来源")) && (await has("手机拍摄")));
await shot("light-39-sources");
const pickTwo = async () => { await tap("资源包操作"); await tap("选择多个"); await tap("道具_一"); await tap("道具_二"); };
await pickTwo();
await shot("light-40-multiselect");
await tap("删除");
await tap("确认删除 2 个");
await sleep(400);
check("选择多个 → 删除 hides both at once", !(await has("道具_一")) && !(await has("道具_二")));
await tap("撤销");
await sleep(5500);
check("…撤销 keeps them", (await state()).resources.filter((r) => r.packId === props.id).length === 3);
await pickTwo();
await tap("删除");
await tap("确认删除 2 个");
await sleep(5500);
check("…and without 撤销 they are deleted together", (await state()).resources.filter((r) => r.packId === props.id).length === 1 && lastReq("POST", /\/resources\/delete$/)?.body?.ids?.length === 2);

// AI 生成图片 (design 20), AI 设计音色 (21), 上传音色 (22).
await open(`${BASE}/mobile/packs`);
await tap("AI 生成图片");
check("AI 生成图片 says what is missing", await has("先写提示词"));
await type("提示词", "雨夜霓虹街口，湿润路面反光");
await tap("2 张");
// A setting card straight in a scrolling sheet must keep its height (it shrank to nothing before flex: none).
check("AI 生成图片 shows 存入资源包", (await js(`document.querySelector('[aria-label="存入资源包"]')?.closest(".m-rows")?.getBoundingClientRect().height ?? 0`)) > 40);
await shot("light-41-ai");
// Every desktop 比例 and 尺寸: 1.5 MP, 自定义像素数, 自定义宽 × 高 (snapped to 32, checked before 生成).
const ratioChips = () => js(`[...document.querySelectorAll("[role=dialog] button[aria-pressed]")].filter((b) => /^\\d+:\\d+$/.test(b.getAttribute("aria-label") ?? "")).length`);
check("AI 生成图片 offers every desktop 比例 (跟随原图 only when editing)", (await ratioChips()) === 8 && !(await has("跟随原图")));
await tap("21:9", true);
await tap("高级设置 · 尺寸 / 种子");
await choose("尺寸", "1.5");
check("…1.5 MP at 21:9", await has("输出尺寸 1856×800"));
await choose("尺寸", "cmp");
await tap("增加像素数", true);
check("…自定义像素数 steps by 0.1 MP", await has("2.1 MP"));
await choose("尺寸", "wh");
await type("宽", "1000");
await type("高", "1500");
check("…自定义宽 × 高 snaps to 32 and ignores 比例", (await has("输出尺寸 992×1504")) && !(await js(`!!document.querySelector('[role=dialog] button[aria-pressed="true"][aria-label="21:9"]')`)));
await shot("light-41b-ai-size");
await type("宽", "100");
check("…a size out of range blocks 生成", (await has("宽高范围 256–4096 像素")) && (await js(`[...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent.trim() === "生成")?.disabled`)));
await choose("尺寸", "1.5");
await tap("生成", true);
await sleep(1500);
const ai = lastReq("POST", /\/generate\/image$/)?.body;
check("AI 生成图片 sends the count, the pack and the size", ai?.count === 2 && !!ai?.packId && ai?.workflow === "t2i" && ai?.size?.sm === "cmp" && ai?.size?.ratio === "21:9" && ai?.size?.cmp === 1.5);
// Generating again needs no retyping: closed (ComfyUI is unreachable here, so 生成 leaves it open) and reopened, the
// sheet has the last input (kept in this browser, as on desktop).
await js("history.back()");
await sleep(500);
const closedFirst = !(await sheetOpen());
await tap("AI 生成图片");
check("…and reopens with the last prompt, count, 比例 and 尺寸", closedFirst
  && (await js(`document.querySelector('[aria-label="提示词"]')?.value`)) === "雨夜霓虹街口，湿润路面反光"
  && (await js(`!!document.querySelector('[role=dialog] button[aria-pressed="true"][aria-label="21:9"]')`))
  && (await js(`[...document.querySelectorAll("[role=dialog] button[aria-pressed=true]")].some((b) => b.textContent.trim() === "2 张")`))
  && (await has("输出尺寸 1856×800")));
await js("history.back()");
await sleep(500);
await tap("AI 设计音色");
check("AI 设计音色 needs a description first", await has("音色描述不能为空"));
await shot("light-42-vdesign");
await js("history.back()");
await sleep(500);
await open(`${BASE}/mobile/packs/${props.id}`);
await tap("添加", true);
await tap("上传音色文件");
check("上传音色 starts from a clip", await has("选择一段参考音频"));
await setFile('input[type=file][accept^="audio"]', path.join(media, "v.wav"));
await sleep(800);
// Final review: 试听 still plays once the clip's length is known (its blob URL must outlive that update).
await tap("试听", true);
await sleep(800);
check("上传音色: the chosen clip plays", (await js(`document.querySelector('[aria-label="试听"] path')?.getAttribute("d")`)) === "M8 5v14");
await tap("试听", true);
await type("音色名称", "老陈 · 沙哑中年");
await type("音色描述", "中年男性，声音沙哑低沉");
await tap("粤语");
await shot("light-43-vupload");
await tap("保存音色");
for (let i = 0; i < 30 && !(await state()).resources.some((r) => r.name === "老陈 · 沙哑中年"); i++) await sleep(300);
const up = (await state()).resources.find((r) => r.name === "老陈 · 沙哑中年");
check("上传音色 saves the clip with its language and description", up?.type === "voice" && up?.meta.lang === "粤语" && up?.description === "中年男性，声音沙哑低沉");

// 默认设置 (design 27) and 管理员配置 (28).
await open(`${BASE}/mobile/me`);
await tap("默认设置");
check("默认设置: an ordinary user only sees them", await has("默认设置由管理员配置"));
await shot("light-44-defaults-user");
await js("history.back()");
await signIn(A);
await open(`${BASE}/mobile/me`);
await tap("默认设置");
await tap("8s");
await sleep(1200);
check("默认设置: an admin changes their own", (await state(A)).config.defDur === 8);
await js("history.back()");
await sleep(400);
await tap("管理员配置");
await until(`document.body.innerText.includes("模板")`);
await shot("light-45-admin");
// Final review: an address typed and the sheet closed without leaving the field (iOS keeps focus) is still saved.
await type("ComfyUI 地址", "http://127.0.0.1:19");
await js("history.back()");
await sleep(1500);
check("管理员配置: a typed address is saved when the sheet closes", (await api("GET", "/api/admin/configs", undefined, A)).body.template.comfyUrl === "http://127.0.0.1:19");
await tap("管理员配置");
await until(`document.body.innerText.includes("模板")`);
await tap("苏晴");
await tap("功能", true);
await tap("功能分页");
await sleep(1500);
const cfgs = (await api("GET", "/api/admin/configs", undefined, A)).body;
check("管理员配置: a switch changes that person's config only", (await state(U)).config.features.tools === true && cfgs.template.features.tools === false);
await shot("light-46-admin-features");
await signIn(U);
await open(`${BASE}/mobile/packs`);
check("…and FaceSwap appears for them", await has("FaceSwap"));
await tap("FaceSwap");
await shot("light-47-faceswap");
await js("history.back()");
await sleep(400);

// Tabs remember their page; 全部终止 stops my jobs.
await open(`${BASE}/mobile/v/${video2.id}`);
await tap("资源包", true);
await until(`location.pathname === "/mobile/packs"`);
await tap("视频", true);
await until(`location.pathname === "/mobile/v/${video2.id}"`, 4000);
check("a tab returns to the page it was left on", (await js("location.pathname")) === `/mobile/v/${video2.id}`);
await open(`${BASE}/mobile/tasks`);
check("全部终止 shows with two of my jobs", await has("全部终止"));
await tap("全部终止");
await tap("再点一次全部终止");
await sleep(2000);
check("全部终止 stops my jobs", !(await state()).jobs.some((j) => j.ownerId === suId) && JSON.stringify(lastReq("POST", /\/queue\/cancel$/)?.body) === JSON.stringify({ all: true, mine: true }));

// ── 电脑版 ──
await signIn(U);
await open(`${BASE}/mobile/me`);
await tap("电脑版");
await until(`location.pathname === "/"`, 10_000);
await sleep(1500);
await open(`${BASE}/`);
check("电脑版: this device stays on the desktop", (await js("location.pathname")) === "/");
await cdp("Network.deleteCookies", { name: "h3v-ui", url: BASE });

// ── dark ──
await open(`${BASE}/mobile`);
await js(`localStorage.setItem("h3m-dark", "1")`);
for (const [name, url] of [["videos", "/mobile"], ["video", `/mobile/v/${video.id}`], ["seg-ref", `/mobile/v/${video.id}/s/${s2.id}`], ["seg-running", `/mobile/v/${video.id}/s/${s3.id}`], ["packs", "/mobile/packs"], ["pack", `/mobile/packs/${pack.id}`], ["tasks", "/mobile/tasks"], ["me", "/mobile/me"]]) {
  await open(BASE + url);
  await shot(`dark-${name}`);
}
check("深色模式 is on", (await js(`document.querySelector("[data-mtheme]").dataset.mtheme`)) === "dark");
await open(`${BASE}/mobile/v/${video.id}/s/${s2.id}`);
await tap("录音测试", true);
await shot("dark-voice-sheet");
await open(`${BASE}/mobile/v/${video2.id}`);
await tap("16:9 · 720P");
await shot("dark-spec");
await open(`${BASE}/mobile/v/${video2.id}`);
await tap("导出");
await shot("dark-export");
await open(`${BASE}/mobile/packs`);
await tap("AI 生成图片");
await shot("dark-ai");

// Nothing in a scrolling page or sheet is squeezed: a card taller than the screen scrolls, it is not cut (after the
// user's 我的 page cut 管理员配置 and 退出登录, 2026-10-27).
const clipped = () => js(`[...document.querySelectorAll(".m-scroll > *")].filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent.trim().slice(0, 16))`);
await js(`localStorage.setItem("h3m-dark", "0")`);
for (const [who, cookie, pages] of [
  ["admin", A, ["/mobile/me"]],
  ["苏晴", U, ["/mobile", `/mobile/v/${video.id}`, `/mobile/v/${video.id}/s/${s2.id}`, "/mobile/packs", `/mobile/packs/${pack.id}`, "/mobile/tasks", "/mobile/me"]],
]) {
  await signIn(cookie);
  for (const url of pages) {
    await open(BASE + url);
    const cut = await clipped();
    check(`${who} ${url}: nothing squeezed${cut.length ? ` (${cut.join(" | ")})` : ""}`, !cut.length);
  }
}

// 导出 · 背景音乐 (2026-10-27): an audio in a pack linked to the video is offered; the export carries it and has sound.
await phone();
await signIn(U);
const musicPack = (await api("POST", "/api/packs", { name: "配乐" }, U)).body.pack;
const musicUp = await upload(path.join(media, "v.wav"), "钢琴配乐.wav", U);
const [bgm] = (await api("POST", `/api/packs/${musicPack.id}/resources`, { uploads: [musicUp] }, U)).body.resources;
await api("PATCH", `/api/videos/${video.id}`, { packIds: [pack.id, musicPack.id] }, U);
await open(`${BASE}/mobile/v/${video.id}`);
await tap("导出");
check("导出 offers the video's pack audio as 背景音乐", bgm?.type === "audio" && (await js(`[...document.querySelectorAll('select[aria-label="背景音乐"] option')].map((o) => o.textContent).join("|")`)) === "不加|钢琴配乐.wav");
await choose("背景音乐", bgm.id);
await tap("明显", true);
const doneBefore = (await state()).exports.filter((e) => e.status === "done").length;
await tap("开始导出");
const exMusic = lastReq("POST", /\/export$/)?.body;
for (let i = 0; i < 60 && (await state()).exports.filter((e) => e.status === "done").length <= doneBefore; i++) await sleep(500);
const musicRun = (await state()).exports.filter((e) => e.videoId === video.id && e.status === "done").at(-1);
check("…the export sends the music and its level, and finishes", exMusic?.music?.resId === bgm.id && exMusic?.music?.volume === 0.6 && !!musicRun);

console.log(`\n${failures.length ? `${failures.length} failed: ${failures.join("；")}` : "all checks passed"} · screenshots in ${OUT}`);
process.exit(failures.length ? 1 : 0);
