# 员工移动端 (/mobile) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A phone web app under `/mobile` in the same Next app, as in the design `EmployeeMobileApp.dc.html`, plus the five backend changes it needs. The backend changes are 原文 staleness, phone recordings as 音色, 申请额度, task history in state, and the phone redirect.

**Architecture:** `src/app/mobile/` holds the routes. Each is a thin page that renders a client screen from `src/components/mobile/`. One client shell, `MobileShell` (in the mobile layout), does the following:
- polls `/api/state` through the existing `useAppState`;
- owns the toasts, the bottom sheets (each pushes a history entry), the deferred deletes behind 撤销 and the mobile theme;
- shows the tab bar.

Derived values live in `src/components/mobile/mvm.ts`, a pure module with tests. Mobile styles are scoped to `[data-mtheme]` in `src/app/mobile/mobile.css`. Server logic is shared with the desktop; the desktop only changes in the staleness note, the 后台 用户 page and the user menu.

**Tech Stack:** Next.js 16.3.8 App Router, React 19.3, drizzle-orm 0.45 + better-sqlite3, zod 4, vitest 5, ffmpeg/ffprobe, headless Chrome over CDP for the E2E.

**Spec:** `docs/superpowers/specs/2026-10-26-mobile-web-app-design.md` (commit 8004052). The design file is extracted at `/private/tmp/claude-501/-Users-chenminghua-ws-h3-video/4d210f85-a9e3-4629-aa36-7c32e685d88e/scratchpad/mobile-design/EmployeeMobileApp.dc.html`. Its markup is in lines 46–732; its logic (texts, colours, rules) is in lines 736–1169.

## Global Constraints

- Next.js 16.3.8 is not the Next in training data. Before writing Next-specific code, read the guide under `node_modules/next/dist/docs/`. That covers `viewport` / `metadata` exports, `redirect`, `headers()` / `cookies()` (both async) and route handlers.
- Nothing is pushed or deployed until the user says so ("推送和部署等你说").
- Never touch or ship `data/` or `.env.local`. Tests use temp data dirs (`useTempDataDir`) and synthetic media (`src/test/media-fixtures.ts`).
- The E2E runs a throwaway instance on 127.0.0.1:3197 with a fresh data dir. ComfyUI is unreachable there, and no job ever goes to the shared GPU (8188 / 8288).
- Mobile CSS variables and the `.btn` / `.input` overrides only apply under `[data-mtheme]`. The desktop must look exactly as before.
- UI copy is the design's Chinese wording unless this plan gives other text.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Test command: `pnpm vitest run <files>`; whole suite `pnpm test`; types `pnpm typecheck`.
- CPU-heavy one-offs run under `systemd-run --user --scope -p MemoryMax=6G` (Linux only). On this Mac, run them directly.

## Review Focus

1. **A phone on plain HTTP opens 录制音色.** The sheet must show the fallback (system recorder / file), never a dead record button. Task 15's E2E opens it through `http://mobile.test:3197`, which is not a secure context.
2. **Back gesture with a sheet open.** It closes the sheet and stays on the page. With an unsaved recording it asks first. Task 15 calls `history.back()` with a sheet open and checks the URL and the sheet.
3. **A deferred delete when the page closes within 4.5 s.** The DELETE must still reach the server (`keepalive` on `pagehide`). Task 15 deletes a segment, navigates away at once, then checks the API.
4. **Polling while typing.** A prompt or name being edited must not be overwritten by the 1 s / 5 s poll. Task 15 types, waits for 6 s of polls, and checks the textarea.
5. **An admin whose 查看范围 is 全部.** Quota, reserved seconds and completion toasts count only their own jobs. Task 8 tests `videoQuota` and `newNotices` with other owners' jobs.

---

### Task 1: 原文 makes the 改写稿 stale (both ends)

**Files:**
- Modify: `src/lib/rewrite-inputs.ts`
- Modify: `src/lib/rewrite-inputs.test.ts`
- Modify: `src/components/videos/RewriteDialog.tsx:157-163` (StaleNote wording)

**Interfaces:**
- Produces: `rewriteInputs(seg: Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "prompt">, …)`. Its JSON gains `prompt` (trimmed).
- Produces: `rewriteChanges(seg: Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "prompt" | "rewrite">, …)` can now also return `"原文"`, last in the list.

- [ ] **Step 1: Write the failing tests**

In `src/lib/rewrite-inputs.test.ts`:
- Change the `S` type and `seg` helper to include `prompt`.
- Update the one exact-JSON expectation.
- Add a test.

```ts
type S = Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "prompt" | "rewrite">;
const seg = (o: Partial<S> = {}): S => ({ mode: "ref", refs: ["r1", "r2"], firstRes: null, lastRes: null, prompt: "", rewrite: null, ...o });
```

In the 音色 test, replace
```ts
    expect(rewriteInputs(seg(), [])).toBe(JSON.stringify({ mode: "ref", subjects: [], refs: ["r1", "r2"] })); // none: keys as before
```
with
```ts
    expect(rewriteInputs(seg(), [])).toBe(JSON.stringify({ mode: "ref", subjects: [], refs: ["r1", "r2"], prompt: "" })); // no 音色 key without 音色
```

Add inside `describe("rewriteChanges — 改写稿已过期", …)`:
```ts
  it("原文 (design 02, 2026-10-26): editing the prompt after the rewrite makes it stale; records from before do not", () => {
    const at = rewriteInputs(seg({ prompt: "@1 回头" }), []);
    expect(rewriteChanges(seg({ prompt: " @1 回头\n", rewrite: rw(at) }), [])).toEqual([]); // surrounding blanks are no edit
    expect(rewriteChanges(seg({ prompt: "@1 回头看", rewrite: rw(at) }), [])).toEqual(["原文"]);
    expect(rewriteChanges(seg({ prompt: "@1 回头看", refs: ["r1"], rewrite: rw(at) }), [])).toEqual(["片段素材", "原文"]);
    const before = JSON.stringify({ mode: "ref", subjects: [], refs: ["r1", "r2"] }); // recorded before 2026-10-26
    expect(rewriteChanges(seg({ prompt: "anything", rewrite: rw(before) }), [])).toEqual([]);
    expect(rewriteChanges(seg({ mode: "text", prompt: "新的", rewrite: rw(rewriteInputs(seg({ mode: "text", prompt: "旧的" }), [])) }), [])).toEqual(["原文"]);
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm vitest run src/lib/rewrite-inputs.test.ts`
Expected: FAIL. The new test gets `[]` where it expects `["原文"]`, and the exact-JSON check fails because `prompt` is missing.

- [ ] **Step 3: Implement**

In `src/lib/rewrite-inputs.ts`:

```ts
/** `voices`: 引用's audio references that are 音色 (a picture's or one of its own), each with its 音色 and description. */
type Inputs = { mode: SegmentMode; subjects?: string[]; refs?: string[]; first?: string | null; last?: string | null; cont?: true; voices?: string[]; prompt?: string };
```

Change the `rewriteInputs` signature and body:
```ts
/**
 * `continues`: the segment pins the previous take (Motion), so the rewrite opens on that take's closing shot (衔接).
 * `voices`: the 音色 it writes into the prompt, as `<reference id>:<音色 id>:<音色描述>` (refVoices); a 音色 or its
 * description changing makes the rewrite stale (design 2026-10-25). `prompt`: the 原文 it was written from (mobile
 * design 02, 2026-10-26), so editing the 原文 makes it stale too.
 */
export function rewriteInputs(seg: Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "prompt">, subjectResIds: string[], continues = false, voices: string[] = []): string {
  const k: Inputs =
    seg.mode === "ref" ? { mode: "ref", subjects: subjectResIds, refs: seg.refs }
    : seg.mode === "frames" ? { mode: "frames", first: seg.firstRes, last: seg.lastRes }
    : { mode: "text" };
  if (continues) k.cont = true;
  if (seg.mode === "ref" && voices.length) k.voices = voices;
  k.prompt = seg.prompt.trim();
  return JSON.stringify(k);
}
```

Change the `rewriteChanges` signature and list:
```ts
/**
 * 改写稿已过期: what changed since the rewrite was written; none for a rewrite made before its inputs were recorded.
 * 原文 counts only for rewrites that recorded it (from 2026-10-26), so older ones do not all go stale at once.
 */
export function rewriteChanges(seg: Pick<Segment, "mode" | "refs" | "firstRes" | "lastRes" | "prompt" | "rewrite">, subjectResIds: string[], continues = false, voices: string[] = []): string[] {
  const was = seg.rewrite?.inputs;
  const now = rewriteInputs(seg, subjectResIds, continues, voices);
  if (!was || was === now) return [];
  const a = JSON.parse(was) as Inputs, b = JSON.parse(now) as Inputs;
  if (a.mode !== b.mode) return ["模式"];
  const differ = (x: unknown, y: unknown) => JSON.stringify(x ?? null) !== JSON.stringify(y ?? null);
  return [
    differ(a.subjects, b.subjects) && "全局主体", differ(a.refs, b.refs) && "片段素材", differ(a.first, b.first) && "首帧", differ(a.last, b.last) && "尾帧",
    differ(a.cont, b.cont) && "衔接", differ(a.voices, b.voices) && "音色", a.prompt !== undefined && a.prompt !== b.prompt && "原文",
  ].filter((x): x is string => !!x);
}
```

In `src/components/videos/RewriteDialog.tsx`, StaleNote: the "按之前的…写的" noun also covers 原文.
```tsx
export function StaleNote({ changed, style }: { changed: string[]; style?: React.CSSProperties }) {
  const what = changed.every((c) => c === "衔接") ? "衔接方式" : changed.every((c) => c === "原文") ? "原文" : "素材";
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--color-accent-800)", ...style }}>
      <Icon name="warn" size={13} />{changed.join("、")}已变更，改写稿是按之前的{what}写的
    </span>
  );
}
```

- [ ] **Step 4: Run the tests and the callers' tests**

Run: `pnpm vitest run src/lib/rewrite-inputs.test.ts src/lib/db/data-migrations.test.ts src/lib/jobs/submit.test.ts src/app/api/api.test.ts`
Expected: PASS.

Run: `pnpm typecheck`
Expected: no errors. The callers (`repo/subjects.ts`, `data-migrations.ts`, `SegmentEditor.tsx`) pass full `Segment` rows, which have `prompt`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/rewrite-inputs.ts src/lib/rewrite-inputs.test.ts src/components/videos/RewriteDialog.tsx
git commit -m "feat(rewrite): editing the 原文 makes the 改写稿 stale

Rewrites now record the trimmed prompt they were written from; older
records without one are not flagged.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Phone recordings as 音色 (WebM / Ogg / AAC accepted, kept as WAV)

**Files:**
- Modify: `src/lib/files.ts:17-21` (MEDIA_EXT)
- Modify: `src/app/api/uploads/route.ts` (error text)
- Modify: `src/lib/media.ts` (add `toWav`)
- Modify: `src/lib/ops.ts:48-71` (`createVoiceFromUpload`)
- Modify: `src/test/media-fixtures.ts` (`makeAudio` codec option)
- Test: `src/app/api/api.test.ts`, `src/app/api/uploads/route.test.ts`

**Interfaces:**
- Produces: `toWav(srcAbs: string, destAbs: string): Promise<void>` in `src/lib/media.ts`.
- Produces: `POST /api/packs/[id]/voices` accepts any upload whose probe shows an audio stream and no video stream. Files that are not `.wav/.mp3/.m4a/.flac` are stored as `files/uploads/<id>.wav`. The client in Task 12 relies on uploading a `录音.webm` / `录音.m4a` from MediaRecorder.

- [ ] **Step 1: Write the failing tests**

`src/test/media-fixtures.ts`: let `makeAudio` choose an encoder.
```ts
/** A 330 Hz tone (RMS about -21 dBFS), `gainDb` louder or quieter; `codec` for containers ffmpeg has no default for (WebM, Ogg: libopus). */
export function makeAudio(abs: string, seconds = 6, gainDb = 0, codec?: string): string {
  prep(abs);
  ff(["-f", "lavfi", "-i", `sine=frequency=330:duration=${seconds}`, ...(gainDb ? ["-af", `volume=${gainDb}dB`] : []), ...(codec ? ["-c:a", codec] : []), abs]);
  return abs;
}
```

`src/app/api/uploads/route.test.ts`, add:
```ts
  it("accepts the audio a phone records (Ogg / Opus / AAC / WebM audio)", async () => {
    for (const name of ["录音.ogg", "录音.opus", "录音.aac", "录音.weba"]) {
      const res = await up(name, new Blob(["a"]));
      expect(res.status, name).toBe(200);
      expect((await res.json()).kind, name).toBe("audio");
    }
  });
```

`src/app/api/api.test.ts`, inside `describe("API", …)` after the 上传音色 test:
```ts
  it("音色 recorded on a phone: WebM and Ogg Opus are kept as WAV; a clip with a picture is refused", async () => {
    const p = (await call(packs.POST, { body: {} })).body.pack;
    for (const ext of ["webm", "ogg"]) {
      const up = await uploadFixture(makeAudio(path.join(dir(), `r.${ext}`), 4, 0, "libopus"), `录音.${ext}`);
      const r = await call(packVoices.POST, { params: { id: p.id }, body: { ...up, name: "录音", desc: "二十出头的女性，声音清亮", text: "夜色压低了整座城市。" } });
      expect(r.status, ext).toBe(200);
      expect(r.body.resource.file, ext).toMatch(/^files\/uploads\/vo_[^/]+\.wav$/);
      expect(r.body.resource.durationSec, ext).toBeCloseTo(4, 0);
      expect(r.body.resource.meta.peaks, ext).toHaveLength(48);
      expect(fs.existsSync(dataPath(r.body.resource.file)), ext).toBe(true);
      expect(fs.readdirSync(dataPath("files/uploads")).filter((f) => f.endsWith(`.${ext}`)), ext).toEqual([]); // the original is not kept
    }
    const clip = await uploadFixture(makeVideo(path.join(dir(), "c.mp4")), "c.mp4");
    const bad = await call(packVoices.POST, { params: { id: p.id }, body: { ...clip, name: "x", desc: "男声" } });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe("参考语音须为纯音频（不能带画面）");
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm vitest run src/app/api/uploads/route.test.ts src/app/api/api.test.ts -t "phone|录音|Ogg"`
Expected: FAIL. The uploads return 400 "不支持的文件类型" for `.ogg`. The voice upload returns 400 "参考语音须为 WAV / MP3 / M4A / FLAC 音频" for `.webm`.

- [ ] **Step 3: Implement**

`src/lib/files.ts`:
```ts
export const MEDIA_EXT: Record<string, "image" | "video" | "audio"> = {
  ".png": "image", ".jpg": "image", ".jpeg": "image", ".webp": "image",
  ".mp4": "video", ".mov": "video", ".webm": "video",
  ".wav": "audio", ".mp3": "audio", ".m4a": "audio", ".flac": "audio",
  // What phones record (员工移动端 2026-10-26): Android Chrome Ogg / WebM Opus, some recorders AAC.
  ".ogg": "audio", ".opus": "audio", ".aac": "audio", ".weba": "audio",
};
```

`src/app/api/uploads/route.ts`, error text:
```ts
  if (!kind) throw new UserError("不支持的文件类型：仅支持图片 PNG/JPG/WEBP、视频 MP4/MOV/WEBM、音频 WAV/MP3/M4A/FLAC/OGG/OPUS/AAC");
```

`src/lib/media.ts`, add after `remuxFaststart`:
```ts
/** Any audio as 16-bit PCM WAV: 音色 recorded in a phone's browser arrive as WebM / Ogg Opus, which ComfyUI may not read. */
export async function toWav(srcAbs: string, destAbs: string): Promise<void> {
  await run(FFMPEG, ["-y", "-v", "error", "-i", srcAbs, "-vn", "-c:a", "pcm_s16le", destAbs]);
}
```

`src/lib/ops.ts`:
- Import `toWav` from `./media` (alongside `audioPeaks, makeThumb, probe`).
- Replace `createVoiceFromUpload` with the version below. A browser's WebM often has no duration in its header, so the duration is read after converting.
```ts
/** Formats a 音色 is kept in as uploaded; anything else is converted to WAV. */
const VOICE_EXT = new Set([".wav", ".mp3", ".m4a", ".flac"]);

/**
 * 上传音色: a reference clip as a 音色 resource of the pack, with its 音色描述 (written into H3 prompts, design
 * 2026-10-25) and, optionally, what the clip says. Any clip with sound and no picture will do (a phone records WebM /
 * Ogg / M4A, 2026-10-26); those not in VOICE_EXT are kept as WAV.
 */
export async function createVoiceFromUpload(packId: string, input: UploadRef & { name: string; desc: string; text?: string; lang?: string }): Promise<Resource> {
  if (!input.desc.trim()) throw new UserError("请填写音色描述");
  if (!repo.getPack(packId)) throw new UserError("资源包不存在", 404);
  if (!mediaKind(input.filename)) throw new UserError("参考语音须为音频文件");
  const id = newId("vo");
  const ext = extOf(input.uploadId);
  let rel = `files/uploads/${id}${ext}`;
  moveFile(uploadRel(input.uploadId), rel);
  let info = await probe(dataPath(rel)).catch(() => null);
  if (info?.hasVideo) {
    removeFiles([rel]);
    throw new UserError("参考语音须为纯音频（不能带画面）");
  }
  if (info?.hasAudio && !VOICE_EXT.has(ext)) {
    const wav = `files/uploads/${id}.wav`;
    try {
      await toWav(dataPath(rel), dataPath(wav));
    } catch {
      removeFiles([rel, wav]);
      throw new UserError("无法读取参考语音，请换一个音频文件");
    }
    removeFiles([rel]);
    rel = wav;
    info = await probe(dataPath(rel)).catch(() => null);
  }
  const d = info?.durationSec ?? 0;
  if (!info?.hasAudio || !(d > 0)) {
    removeFiles([rel]);
    throw new UserError("无法读取参考语音，请换一个音频文件");
  }
  const text = input.text?.trim() ?? "";
  const lang = input.lang ?? (!text || /[㐀-鿿]/.test(text) ? "中文普通话" : "English");
  const voice = repo.createResource({
    id, packId, type: "voice", source: "upload", name: input.name.trim(), status: "ready", file: rel, durationSec: d,
    meta: { ...(text ? { text } : {}), lang, peaks: await audioPeaks(dataPath(rel), 48) },
  });
  return repo.updateResource(voice.id, { description: input.desc.trim() })!;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm vitest run src/app/api/uploads/route.test.ts src/app/api/api.test.ts`
Expected: PASS, including the existing "上传音色 saves a 音色 resource…" test.

- [ ] **Step 5: Commit**

```bash
git add src/lib/files.ts src/app/api/uploads/route.ts src/lib/media.ts src/lib/ops.ts src/test/media-fixtures.ts src/app/api/uploads/route.test.ts src/app/api/api.test.ts
git commit -m "feat(voice): 音色 from a phone's recorder: WebM / Ogg / AAC kept as WAV

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Rename a resource (素材预览 · 改名)

The spec's 素材预览 renames materials, but `PATCH /api/resources/[id]` only takes `description` today.

**Files:**
- Modify: `src/app/api/resources/[id]/route.ts`
- Test: `src/app/api/api.test.ts`

**Interfaces:**
- Produces: `PATCH /api/resources/[id]` with `{ name?: string (trimmed, 1–120), description?: string (≤2000) }`. Task 13's preview sheet uses it.

- [ ] **Step 1: Write the failing test** (in `describe("API", …)`)

```ts
  it("renames a resource (素材预览); an empty name is refused", async () => {
    const p = (await call(packs.POST, { body: {} })).body.pack;
    const up = await uploadFixture(makeImage(path.join(dir(), "n.png")), "IMG_2041.png");
    const r = (await call(packRes.POST, { params: { id: p.id }, body: { uploads: [up] } })).body.resources[0];
    const ok = await call(resourceId.PATCH, { method: "PATCH", params: { id: r.id }, body: { name: " 阿离_雨中 " } });
    expect(ok.body.resource).toMatchObject({ name: "阿离_雨中", description: "" });
    expect((await call(resourceId.PATCH, { method: "PATCH", params: { id: r.id }, body: { name: " " } })).status).toBe(400);
    expect((await call(resourceId.PATCH, { method: "PATCH", params: { id: r.id }, body: { description: "竖幅实拍" } })).body.resource).toMatchObject({ name: "阿离_雨中", description: "竖幅实拍" });
  });
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm vitest run src/app/api/api.test.ts -t "renames a resource"`
Expected: FAIL with a 400. The current schema requires `description`.

- [ ] **Step 3: Implement** in `src/app/api/resources/[id]/route.ts`

```ts
/** 图片描述 (design v16), 音色描述 (design 2026-10-25), and the name (素材预览 · 改名, mobile 2026-10-26). */
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const patch = await readJson(req, z.object({ name: z.string().trim().min(1, "名称不能为空").max(120).optional(), description: z.string().max(2000).optional() }));
  const resource = updateResource((await ctx.params).id, patch);
  if (!resource) throw new UserError("资源不存在", 404);
  return json({ resource });
});
```

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm vitest run src/app/api/api.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "src/app/api/resources/[id]/route.ts" src/app/api/api.test.ts
git commit -m "feat(resources): rename a resource through PATCH

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 申请额度 (table, user API, admin API, AppState.quotaRequest)

**Files:**
- Modify: `src/lib/db/schema.ts` (add `quotaRequests`)
- Create: `drizzle/0020_quota_requests.sql` + `drizzle/meta/*` (generated)
- Modify: `src/lib/types.ts` (QuotaRequest, AppState.quotaRequest)
- Create: `src/lib/repo/quota-requests.ts`; Modify: `src/lib/repo/index.ts`
- Create: `src/app/api/quota-requests/route.ts`
- Create: `src/app/api/admin/quota-requests/route.ts`, `src/app/api/admin/quota-requests/[id]/route.ts`
- Modify: `src/lib/state.ts`
- Test: `src/app/api/admin/quota-requests.test.ts`

**Interfaces:**
- Produces, in `src/lib/types.ts`:
  ```ts
  export type QuotaRequestStatus = "pending" | "approved" | "rejected";
  export type QuotaRequest = { id: string; userId: string; note: string; status: QuotaRequestStatus; createdAt: number; decidedAt: number | null; decidedBy: string | null; granted: number | null };
  ```
- Produces: `AppState.quotaRequest: QuotaRequest | null`, the signed-in user's latest request.
- Produces: `POST /api/quota-requests {note?: string ≤200}` returns `{request}`. It returns 409 "已有待处理的申请，请等管理员处理" when one is pending.
- Produces: `GET /api/admin/quota-requests` returns `{requests: AdminQuotaRequest[]}`. Pending requests come first, oldest first, then the latest 50 decided. `AdminQuotaRequest` lives in `src/lib/types.ts`, where Task 6 imports it: `QuotaRequest & { user: { id: string; name: string; email: string; quotaVideoSec: number } | null; usedVideoSec: number; decidedByName: string | null }`.
- Produces: `POST /api/admin/quota-requests/[id]` takes `{action: "approve", quotaVideoSec: int ≥0}` or `{action: "reject"}` and returns `{request}`. It returns 404 when the request is missing and 409 when it is no longer pending. Both actions write an audit entry: 「批准额度申请 · {name} · 视频 {old} → {new} 秒」 or 「拒绝额度申请 · {name}」.
- Produces: repo functions `createQuotaRequest`, `getQuotaRequest`, `latestQuotaRequest`, `pendingQuotaRequest`, `listQuotaRequests`, `countPendingQuotaRequests`, `decideQuotaRequest` (signatures in Step 3).

- [ ] **Step 1: Write the failing tests** in `src/app/api/admin/quota-requests.test.ts`

```ts
import { describe, expect, it } from "vitest";
import * as repo from "@/lib/repo";
import { useTempDataDir } from "@/test/env";
import { call, userCookie } from "@/test/routes";
import * as mine from "../quota-requests/route";
import * as state from "../state/route";
import * as log from "./log/route";
import * as decide from "./quota-requests/[id]/route";
import * as list from "./quota-requests/route";

useTempDataDir();
const userLog = async () => (await call(log.GET, { method: "GET", url: "http://x/api/admin/log?type=user" })).body.entries.map((e: { action: string; detail: string }) => `${e.action} · ${e.detail}`);

describe("申请额度 (2026-10-26)", () => {
  it("a user asks once at a time, with a note; the request shows in their state", async () => {
    const { user, cookie } = userCookie("su@x.cn");
    expect((await call(state.GET, { method: "GET", cookie })).body.quotaRequest).toBeNull();
    const r = await call(mine.POST, { body: { note: " 预告片还差 3 个片段 " }, cookie });
    expect(r.status).toBe(200);
    expect(r.body.request).toMatchObject({ userId: user.id, note: "预告片还差 3 个片段", status: "pending", granted: null });
    const again = await call(mine.POST, { body: {}, cookie });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("已有待处理的申请，请等管理员处理");
    expect((await call(state.GET, { method: "GET", cookie })).body.quotaRequest).toMatchObject({ id: r.body.request.id, status: "pending" });
  });

  it("an admin approves with a new quota: the quota changes at once, it is logged, and the user may ask again", async () => {
    const { user, cookie } = userCookie("su@x.cn");
    repo.recordUsage({ userId: user.id, jobId: "j", kind: "video", amount: 280 });
    const id = (await call(mine.POST, { body: {}, cookie })).body.request.id;
    const l = (await call(list.GET, { method: "GET" })).body.requests;
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ id, status: "pending", user: { id: user.id, name: "su", quotaVideoSec: 300 }, usedVideoSec: 280, decidedByName: null });
    const ok = await call(decide.POST, { params: { id }, body: { action: "approve", quotaVideoSec: 420 } });
    expect(ok.status).toBe(200);
    expect(ok.body.request).toMatchObject({ status: "approved", granted: 420 });
    expect(repo.getUser(user.id)!.quotaVideoSec).toBe(420);
    expect((await call(state.GET, { method: "GET", cookie })).body.quotaRequest).toMatchObject({ id, status: "approved", granted: 420 });
    expect((await call(decide.POST, { params: { id }, body: { action: "reject" } })).status).toBe(409);
    expect(await userLog()).toContain("批准额度申请 · su · 视频 300 → 420 秒");
    expect((await call(list.GET, { method: "GET" })).body.requests[0]).toMatchObject({ decidedByName: "测试管理员" });
    expect((await call(mine.POST, { body: {}, cookie })).status).toBe(200);
  });

  it("a rejection keeps the quota and is logged", async () => {
    const { user, cookie } = userCookie("su@x.cn");
    const id = (await call(mine.POST, { body: {}, cookie })).body.request.id;
    expect((await call(decide.POST, { params: { id }, body: { action: "reject" } })).body.request).toMatchObject({ status: "rejected", granted: null });
    expect(repo.getUser(user.id)!.quotaVideoSec).toBe(300);
    expect(await userLog()).toContain("拒绝额度申请 · su");
    expect((await call(decide.POST, { params: { id }, body: { action: "approve", quotaVideoSec: -1 } })).status).toBe(400);
  });

  it("only admins list or decide; an unknown request is 404", async () => {
    const { cookie } = userCookie("su@x.cn");
    const id = (await call(mine.POST, { body: {}, cookie })).body.request.id;
    expect((await call(list.GET, { method: "GET", cookie })).status).toBe(403);
    expect((await call(decide.POST, { params: { id }, body: { action: "reject" }, cookie })).status).toBe(403);
    expect((await call(decide.POST, { params: { id: "qr_nope" }, body: { action: "reject" } })).status).toBe(404);
    expect((await call(mine.POST, { body: {}, cookie: "" })).status).toBe(401);
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm vitest run src/app/api/admin/quota-requests.test.ts`
Expected: FAIL. The route modules `../quota-requests/route` etc. do not exist yet.

- [ ] **Step 3: Implement**

`src/lib/db/schema.ts`, after `auditLog`:
```ts
/**
 * 申请额度 (员工移动端 2026-10-26): a user asks for more video seconds; an admin approves, setting the new monthly quota
 * (`granted`), or rejects. One pending request per user.
 */
export const quotaRequests = sqliteTable("quota_requests", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  note: text("note").notNull().default(""),
  status: text("status", { enum: ["pending", "approved", "rejected"] }).notNull(),
  createdAt: integer("created_at").notNull(),
  decidedAt: integer("decided_at"),
  decidedBy: text("decided_by"),
  granted: integer("granted"),
}, (t) => [index("quota_requests_user").on(t.userId, t.createdAt)]);
```

Generate the migration:
Run: `pnpm db:generate --name quota_requests`
Expected: `drizzle/0020_quota_requests.sql` (CREATE TABLE `quota_requests` … with the FK and the CREATE INDEX), plus `drizzle/meta/0020_snapshot.json` and an updated `_journal.json`. Read the SQL. It must only create the table and the index.

`src/lib/types.ts`: add before `AppState`, and extend `AppState`:
```ts
export type QuotaRequestStatus = "pending" | "approved" | "rejected";
/** 申请额度 (员工移动端 2026-10-26): `granted` is the monthly video quota (seconds) an approval set. */
export type QuotaRequest = { id: string; userId: string; note: string; status: QuotaRequestStatus; createdAt: number; decidedAt: number | null; decidedBy: string | null; granted: number | null };
/** 后台 · 额度申请: a request with its user's quota and this month's video use. */
export type AdminQuotaRequest = QuotaRequest & { user: { id: string; name: string; email: string; quotaVideoSec: number } | null; usedVideoSec: number; decidedByName: string | null };
```
```ts
  /** The signed-in user's latest 申请额度, whatever its status. */
  quotaRequest: QuotaRequest | null;
```
(Add it as a field of `AppState` after `usage`.)

`src/lib/repo/quota-requests.ts`:
```ts
import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import { getDb } from "../db";
import { quotaRequests } from "../db/schema";
import { newId } from "../ids";
import type { QuotaRequest } from "../types";

export function createQuotaRequest(userId: string, note: string): QuotaRequest {
  const row: QuotaRequest = { id: newId("qr"), userId, note: note.trim(), status: "pending", createdAt: Date.now(), decidedAt: null, decidedBy: null, granted: null };
  getDb().insert(quotaRequests).values(row).run();
  return row;
}
export const getQuotaRequest = (id: string): QuotaRequest | undefined => getDb().select().from(quotaRequests).where(eq(quotaRequests.id, id)).get();
/** The user's latest request, whatever its status (in writing order within a millisecond). */
export const latestQuotaRequest = (userId: string): QuotaRequest | undefined =>
  getDb().select().from(quotaRequests).where(eq(quotaRequests.userId, userId)).orderBy(desc(quotaRequests.createdAt), desc(sql`rowid`)).get();
export const pendingQuotaRequest = (userId: string): QuotaRequest | undefined =>
  getDb().select().from(quotaRequests).where(and(eq(quotaRequests.userId, userId), eq(quotaRequests.status, "pending"))).get();
/** Pending requests oldest first, then the latest `decided` decided ones. */
export function listQuotaRequests(decided = 50): QuotaRequest[] {
  const db = getDb();
  return [
    ...db.select().from(quotaRequests).where(eq(quotaRequests.status, "pending")).orderBy(asc(quotaRequests.createdAt), asc(sql`rowid`)).all(),
    ...db.select().from(quotaRequests).where(ne(quotaRequests.status, "pending")).orderBy(desc(quotaRequests.decidedAt), desc(sql`rowid`)).limit(decided).all(),
  ];
}
export const countPendingQuotaRequests = (): number => getDb().select({ n: count() }).from(quotaRequests).where(eq(quotaRequests.status, "pending")).get()!.n;
/** Approves (with the new quota) or rejects a pending request; undefined when it is not pending (any more). */
export function decideQuotaRequest(id: string, d: { status: "approved"; granted: number } | { status: "rejected" }, by: string): QuotaRequest | undefined {
  const set = { status: d.status, granted: d.status === "approved" ? d.granted : null, decidedAt: Date.now(), decidedBy: by };
  const ok = getDb().update(quotaRequests).set(set).where(and(eq(quotaRequests.id, id), eq(quotaRequests.status, "pending"))).run().changes === 1;
  return ok ? getQuotaRequest(id) : undefined;
}
```

`src/lib/repo/index.ts`: add `export * from "./quota-requests";`.

`src/app/api/quota-requests/route.ts`:
```ts
import { z } from "zod";
import { currentUser } from "@/lib/auth/context";
import { atomically } from "@/lib/db";
import { json, readJson, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

/** 申请额度 (员工移动端 2026-10-26): more video seconds this month, with an optional note; one pending request at a time. */
export const POST = route(async (req: Request) => {
  const b = await readJson(req, z.object({ note: z.string().trim().max(200).optional() }));
  const me = currentUser();
  const request = atomically(() => {
    if (repo.pendingQuotaRequest(me.id)) throw new UserError("已有待处理的申请，请等管理员处理", 409);
    return repo.createQuotaRequest(me.id, b.note ?? "");
  });
  return json({ request });
});
```

`src/app/api/admin/quota-requests/route.ts`:
```ts
import { json, route } from "@/lib/http";
import { monthStart } from "@/lib/quota";
import * as repo from "@/lib/repo";
import type { AdminQuotaRequest } from "@/lib/types";

/** 用户管理 · 额度申请: pending requests first, with each user's quota and this month's use, then recent decisions. */
export const GET = route(async () => {
  const since = monthStart();
  const requests: AdminQuotaRequest[] = repo.listQuotaRequests().map((r) => {
    const u = repo.getUser(r.userId);
    return {
      ...r, user: u ? { id: u.id, name: u.name, email: u.email, quotaVideoSec: u.quotaVideoSec } : null,
      usedVideoSec: repo.usageTotals(r.userId, since).videoSec, decidedByName: r.decidedBy ? repo.getUser(r.decidedBy)?.name ?? null : null,
    };
  });
  return json({ requests });
}, { admin: true });
```

`src/app/api/admin/quota-requests/[id]/route.ts`:
```ts
import { z } from "zod";
import { currentUser } from "@/lib/auth/context";
import { atomically } from "@/lib/db";
import { json, readJson, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), quotaVideoSec: z.number().int("请填写整数").min(0, "额度不能为负").max(1_000_000) }),
  z.object({ action: z.literal("reject") }),
]);
/** 批准 (sets the user's monthly video quota to `quotaVideoSec` at once) or 拒绝 a pending 申请额度; both are logged. */
export const POST = route(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const b = await readJson(req, Body);
  const me = currentUser();
  const r = repo.getQuotaRequest(id);
  if (!r) throw new UserError("申请不存在", 404);
  const u = repo.getUser(r.userId);
  if (!u) throw new UserError("用户不存在", 404);
  const request = atomically(() => {
    const d = repo.decideQuotaRequest(id, b.action === "approve" ? { status: "approved", granted: b.quotaVideoSec } : { status: "rejected" }, me.id);
    if (!d) throw new UserError("这条申请已经处理过了", 409);
    if (b.action === "approve") repo.updateUser(u.id, { quotaVideoSec: b.quotaVideoSec });
    return d;
  });
  if (b.action === "approve") repo.logEvent("user", "批准额度申请", `${u.name} · 视频 ${u.quotaVideoSec} → ${b.quotaVideoSec} 秒`);
  else repo.logEvent("user", "拒绝额度申请", u.name);
  return json({ request });
}, { admin: true });
```

`src/lib/state.ts`: in the returned object, after `usage`:
```ts
    quotaRequest: me ? repo.latestQuotaRequest(me.id) ?? null : null,
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm vitest run src/app/api/admin/quota-requests.test.ts src/app/api/admin/users.test.ts src/lib/db/data-migrations.test.ts`
Expected: PASS.
Run: `pnpm typecheck`
Expected: no errors. If a test builds an `AppState` literal, add `quotaRequest: null` there.

- [ ] **Step 5: Commit**

```bash
git add src/lib/db/schema.ts drizzle src/lib/types.ts src/lib/repo/quota-requests.ts src/lib/repo/index.ts src/app/api/quota-requests src/app/api/admin/quota-requests src/app/api/admin/quota-requests.test.ts src/lib/state.ts
git commit -m "feat(quota): 申请额度 — users ask, admins approve with a new quota or reject

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: AppState.history (任务 · 最近)

**Files:**
- Modify: `src/lib/repo/jobs.ts` (add `listFinishedJobs`)
- Modify: `src/lib/types.ts` (HistoryJob, AppState.history)
- Modify: `src/lib/state.ts`
- Test: `src/app/api/state-history.test.ts`

**Interfaces:**
- Produces, in `src/lib/types.ts`: `export type HistoryJob = Pick<Job, "id" | "kind" | "label" | "whereLabel" | "targetId" | "status" | "error" | "finishedAt" | "ownerId">;` (the spec's fields plus `ownerId`, which the mobile completion toasts filter on).
- Produces: `AppState.history: HistoryJob[]`. It holds the jobs in the 查看范围 that ended (success / error / cancelled) in the last 3 days, latest first, at most 30.
- Produces: `listFinishedJobs(since: number, limit: number): Job[]` in repo/jobs.

- [ ] **Step 1: Write the failing test** `src/app/api/state-history.test.ts`

```ts
import { describe, expect, it } from "vitest";
import * as repo from "@/lib/repo";
import type { Job } from "@/lib/types";
import { useTempDataDir } from "@/test/env";
import { call, userCookie } from "@/test/routes";
import * as state from "./state/route";

useTempDataDir();
let n = 0;
function ended(ownerId: string, status: Job["status"], finishedAt: number | null, error: string | null = null): string {
  const j = repo.createJob({ kind: "segment", targetId: "sg_x", promptId: `p${++n}`, status: "queued", samplerNode: null, workflowName: "wf", label: `片段 ${n}`, whereLabel: "雨夜追踪", remoteInputs: [], meta: {} });
  repo.updateJob(j.id, { ownerId, status, finishedAt, error });
  return j.id;
}

describe("AppState.history (任务 · 最近)", () => {
  it("lists the scope's jobs that ended in the last 3 days, latest first, at most 30", async () => {
    const { user: su, cookie } = userCookie("su@x.cn");
    const { user: chen } = userCookie("chen@x.cn");
    const now = Date.now();
    const ids = Array.from({ length: 31 }, (_, i) => ended(su.id, i % 2 ? "error" : "success", now - i * 60_000, i % 2 ? "ComfyUI 节点超时" : null));
    ended(su.id, "cancelled", now - 4 * 86_400_000); // too old
    const other = ended(chen.id, "success", now);
    ended(su.id, "queued", null); // still waiting
    const h = (await call(state.GET, { method: "GET", cookie })).body.history;
    expect(h).toHaveLength(30);
    expect(h.map((x: { id: string }) => x.id)).toEqual(ids.slice(0, 30));
    expect(h[1]).toEqual({ id: ids[1], kind: "segment", label: "片段 2", whereLabel: "雨夜追踪", targetId: "sg_x", status: "error", error: "ComfyUI 节点超时", finishedAt: now - 60_000, ownerId: su.id });
    // An admin viewing 全部 sees everyone's.
    expect((await call(state.GET, { method: "GET" })).body.history[0].id).toBe(other);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm vitest run src/app/api/state-history.test.ts`
Expected: FAIL. `history` is `undefined`.

- [ ] **Step 3: Implement**

`src/lib/repo/jobs.ts`: add `gte` to the drizzle import and:
```ts
/** Jobs that ended (成功 / 失败 / 已终止) at `since` or later, latest first. */
export const listFinishedJobs = (since: number, limit: number): Job[] =>
  getDb().select().from(jobs).where(and(inArray(jobs.status, ["success", "error", "cancelled"]), gte(jobs.finishedAt, since))).orderBy(desc(jobs.finishedAt), desc(sql`rowid`)).limit(limit).all();
```

`src/lib/types.ts`: after `ActiveJob`:
```ts
/** 任务 · 最近 (员工移动端 2026-10-26): a job that ended lately; `ownerId` lets a client tell its own from others'. */
export type HistoryJob = Pick<Job, "id" | "kind" | "label" | "whereLabel" | "targetId" | "status" | "error" | "finishedAt" | "ownerId">;
```
and in `AppState`, after `jobs: ActiveJob[];`:
```ts
  /** Jobs in the 查看范围 that ended in the last 3 days, latest first, at most 30. */
  history: HistoryJob[];
```

`src/lib/state.ts`: at the top add
```ts
const HISTORY_DAYS = 3, HISTORY_MAX = 30;
```
and in the returned object after `jobs: …,`:
```ts
    // Enough rows that a 查看范围 holding only some of them still fills the list.
    history: repo.listFinishedJobs(Date.now() - HISTORY_DAYS * 86_400_000, 500).filter((j) => repo.inScope(j.ownerId)).slice(0, HISTORY_MAX)
      .map(({ id, kind, label, whereLabel, targetId, status, error, finishedAt, ownerId }) => ({ id, kind, label, whereLabel, targetId, status, error, finishedAt, ownerId })),
```

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm vitest run src/app/api/state-history.test.ts src/app/api/api.test.ts && pnpm typecheck`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/repo/jobs.ts src/lib/types.ts src/lib/state.ts src/app/api/state-history.test.ts
git commit -m "feat(state): jobs that ended in the last 3 days (任务 · 最近)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 6: 后台 · 用户 page — pending 额度申请 and the nav badge

**Files:**
- Create: `src/components/admin/QuotaRequests.tsx`
- Modify: `src/components/admin/AdminFrame.tsx` (context gains `pendingQuota`, `refreshPending`; badge on 用户管理)
- Modify: `src/components/admin/UsersAdmin.tsx` (renders `<QuotaRequests>` above the search row)

**Interfaces:**
- Consumes: `GET /api/admin/quota-requests`, `POST /api/admin/quota-requests/[id]` and `AdminQuotaRequest` from Task 4.
- Produces: `useAdmin()` now returns `{ me, toast, pendingQuota: number, refreshPending: () => void }`.

No unit test: this is UI over Task 4's tested API. Task 15's E2E approves a request on this page at desktop size and screenshots it.

- [ ] **Step 1: AdminFrame context and badge**

In `src/components/admin/AdminFrame.tsx`:
```tsx
type Admin = { me: User; toast: (msg: string) => void; pendingQuota: number; refreshPending: () => void };
```
Inside `AdminFrame`, after the `/api/auth/me` effect:
```tsx
  // 额度申请 waiting for an admin: a count on 用户管理 (员工移动端 2026-10-26).
  const [pendingQuota, setPendingQuota] = useState(0);
  const refreshPending = useCallback(() => {
    void fetch("/api/admin/quota-requests", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
      .then((d: { requests: { status: string }[] } | null) => { if (d) setPendingQuota(d.requests.filter((r) => r.status === "pending").length); })
      .catch(() => undefined);
  }, []);
  useEffect(() => { if (me?.role === "admin") refreshPending(); }, [me, refreshPending]);
```
In the nav link, after `<Icon name={p.icon} />{p.label}`:
```tsx
                        {p.href === "/admin/users" && pendingQuota > 0 && (
                          <span title="待处理的额度申请" style={{ marginLeft: "auto", minWidth: 18, height: 18, padding: "0 5px", boxSizing: "border-box", borderRadius: 9, background: "var(--color-accent)", color: "#fff", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{pendingQuota}</span>
                        )}
```
Change the provider value to `{ me, toast, pendingQuota, refreshPending }`.

- [ ] **Step 2: Create `src/components/admin/QuotaRequests.tsx`**

```tsx
"use client";
import { useCallback, useEffect, useState } from "react";
import type { AdminQuotaRequest } from "@/lib/types";
import { api } from "../api";
import { Icon } from "../ui/Icon";
import { takeTime } from "../vm";
import { useAdmin } from "./AdminFrame";

/**
 * 用户管理 · 额度申请 (员工移动端 2026-10-26): pending requests above the user table. 批准 sets the user's monthly video
 * quota to the number typed (default: current + 60 s) at once; 拒绝 leaves it.
 */
export function QuotaRequests({ onDecided }: { onDecided: () => void }) {
  const { toast, refreshPending } = useAdmin();
  const [reqs, setReqs] = useState<AdminQuotaRequest[]>([]);
  const [quota, setQuota] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => setReqs((await api.get<{ requests: AdminQuotaRequest[] }>("/api/admin/quota-requests")).requests), []);
  useEffect(() => { load().catch((e: Error) => toast(e.message)); }, [load, toast]);
  const pending = reqs.filter((r) => r.status === "pending" && r.user);
  if (!pending.length) return null;
  const decide = async (r: AdminQuotaRequest, approve: boolean) => {
    const u = r.user!;
    const next = Number(quota[r.id] ?? u.quotaVideoSec + 60);
    setBusy(r.id);
    try {
      await api.post(`/api/admin/quota-requests/${r.id}`, approve ? { action: "approve", quotaVideoSec: next } : { action: "reject" });
      toast(approve ? `已批准 · ${u.name} 的视频额度调整为 ${next} 秒` : `已拒绝 ${u.name} 的额度申请`);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(null);
    await load().catch(() => undefined);
    refreshPending();
    onDecided();
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 14, borderRadius: 8, background: "var(--color-accent-100)" }}>
      <span style={{ fontSize: 13, fontWeight: 700, color: "var(--color-accent-800)" }}>额度申请 · 待处理 {pending.length}</span>
      {pending.map((r) => {
        const u = r.user!;
        const value = quota[r.id] ?? String(u.quotaVideoSec + 60);
        const n = Number(value);
        return (
          <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "10px 12px", borderRadius: 6, background: "var(--color-surface)" }}>
            <div style={{ flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{u.name} <span style={{ fontSize: 12, fontWeight: 400, color: "var(--color-neutral-600)" }}>{u.email} · {takeTime(r.createdAt)}</span></span>
              <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>本月视频已用 {Math.round(r.usedVideoSec)} / {u.quotaVideoSec} 秒{r.note ? ` · 「${r.note}」` : ""}</span>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--color-neutral-700)" }}>
              新额度
              <input className="input" type="number" min={0} step={10} value={value} onChange={(e) => setQuota((q) => ({ ...q, [r.id]: e.target.value }))} style={{ width: 96 }} />
              秒
            </label>
            <button className="btn btn-primary" disabled={busy === r.id || !Number.isInteger(n) || n < 0} onClick={() => void decide(r, true)} style={{ gap: 5 }}><Icon name="check" size={14} />批准</button>
            <button className="btn btn-secondary" disabled={busy === r.id} onClick={() => void decide(r, false)}>拒绝</button>
          </div>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 3: Show it on 用户管理**

In `src/components/admin/UsersAdmin.tsx`:
- import `{ QuotaRequests } from "./QuotaRequests"`;
- make the returned fragment's first child `<QuotaRequests onDecided={() => void load().catch(() => undefined)} />` (before the search/filter row).

- [ ] **Step 4: Typecheck**

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/admin/QuotaRequests.tsx src/components/admin/AdminFrame.tsx src/components/admin/UsersAdmin.tsx
git commit -m "feat(admin): 额度申请 on 用户管理 — approve with a new quota or reject; count on the nav

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Phones go to /mobile; 电脑版 / 手机版

**Files:**
- Create: `src/lib/ui-mode.ts`, `src/lib/ui-mode.test.ts`
- Modify: `src/app/page.tsx`
- Modify: `src/components/UserMenu.tsx` (adds 手机版)

**Interfaces:**
- Produces, from `src/lib/ui-mode.ts`:
  - `UI_COOKIE = "h3v-ui"`;
  - `isPhoneUA(ua: string): boolean`;
  - `wantsMobile(ua: string, uiCookie: string | undefined): boolean`;
  - `switchUi(to: "desktop" | "mobile"): void`. This is client-only and is used by Task 14's 我的 page.
- Ruling: the spec puts "UA 判断" with the mvm tests. It lives in `src/lib/ui-mode.ts` instead, because the server page imports it and `components/mobile` is client UI.

- [ ] **Step 1: Write the failing test** `src/lib/ui-mode.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { isPhoneUA, wantsMobile } from "./ui-mode";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36";
const WECHAT = "Mozilla/5.0 (Linux; Android 13; V2154A Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 XWEB/1160065 MicroMessenger/8.0.47.2560(0x28002F35) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

describe("自动跳转 (员工移动端 2026-10-26)", () => {
  it("phones are iPhones and Android phones; tablets and computers are not", () => {
    expect([IPHONE, ANDROID, WECHAT].map(isPhoneUA)).toEqual([true, true, true]);
    expect([ANDROID_TABLET, IPAD, MAC, ""].map(isPhoneUA)).toEqual([false, false, false, false]);
  });
  it("a phone goes to /mobile unless this device chose 电脑版", () => {
    expect(wantsMobile(IPHONE, undefined)).toBe(true);
    expect(wantsMobile(IPHONE, "desktop")).toBe(false);
    expect(wantsMobile(IPHONE, "")).toBe(true);
    expect(wantsMobile(MAC, undefined)).toBe(false);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm vitest run src/lib/ui-mode.test.ts`
Expected: FAIL. `./ui-mode` cannot be resolved.

- [ ] **Step 3: Implement**

`src/lib/ui-mode.ts`:
```ts
/** 自动跳转 (员工移动端 2026-10-26): a phone opening / goes to /mobile unless this device chose 电脑版. */
export const UI_COOKIE = "h3v-ui";

/** A phone, not a tablet: an iPhone / iPod, or Android saying "Mobile" (Android tablets leave it out; iPadOS sends a Mac UA). */
export function isPhoneUA(ua: string): boolean {
  if (/iPad|Tablet/i.test(ua)) return false;
  return /iPhone|iPod/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua));
}

export const wantsMobile = (ua: string, uiCookie: string | undefined): boolean => uiCookie !== "desktop" && isPhoneUA(ua);

/** 电脑版: this device stays on the desktop for a year. 手机版: back to choosing by device. Then opens that UI. */
export function switchUi(to: "desktop" | "mobile"): void {
  document.cookie = to === "desktop" ? `${UI_COOKIE}=desktop; path=/; max-age=31536000; samesite=lax` : `${UI_COOKIE}=; path=/; max-age=0; samesite=lax`;
  window.location.href = to === "desktop" ? "/" : "/mobile";
}
```

`src/app/page.tsx` (`headers()` and `cookies()` are async in Next 16; see `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/headers.md`, `cookies.md`, `redirect.md`):
```tsx
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Workbench } from "@/components/Workbench";
import { UI_COOKIE, wantsMobile } from "@/lib/ui-mode";

/** The desktop workbench; a phone goes to /mobile unless this device chose 电脑版 (h3v-ui=desktop). */
export default async function Page() {
  const [h, c] = await Promise.all([headers(), cookies()]);
  if (wantsMobile(h.get("user-agent") ?? "", c.get(UI_COOKIE)?.value)) redirect("/mobile");
  return <Workbench />;
}
```

`src/components/UserMenu.tsx`: import `{ switchUi } from "@/lib/ui-mode"` and add before the 修改密码 link:
```tsx
            <button onClick={() => switchUi("mobile")} className="hov-tint" style={{ ...item, borderBottom: "1px solid var(--color-divider)" }}>手机版</button>
```

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm vitest run src/lib/ui-mode.test.ts && pnpm typecheck`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/ui-mode.ts src/lib/ui-mode.test.ts src/app/page.tsx src/components/UserMenu.tsx
git commit -m "feat(mobile): phones opening / go to /mobile; 电脑版 / 手机版 switch

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: mvm.ts — what the phone screens derive (tested)

**Files:**
- Create: `src/components/mobile/mvm.ts`
- Create: `src/components/mobile/mvm.test.ts`

**Interfaces:**
- Consumes:
  - `HistoryJob` and `AppState.history` (Task 5), `AppState.quotaRequest` (Task 4);
  - `rewriteChanges` with 原文 (Task 1);
  - existing `segmentJobs`, `staleReason`, `segVoices`, `segSubjects`, `segIndex`, `voiceShort` (`src/components/vm.ts`);
  - `effectivePrompt` (`src/components/videos/pick.ts`), `connects`, `voiceSig`, `MAX_REFS`, `MAX_AUDIO_REFS`.
- Produces, all exported from `src/components/mobile/mvm.ts` (Tasks 9–14 rely on these exact names):
  - Helpers and quota: `videoShort(name)`, `videoSegs(segs, videoId)`, `videoQuota(me, usedSec, jobs) → Quota { quota, used, reserved, remaining }`.
  - Segment state: `type SegKind`, `type SegView`, `segView(seg, video, index, jobs)`.
  - Video cards: `videoCard(video, segs, jobs, packs) → { strip: {k, progress, sec}[], summary, generating, packs, done, total, totalSec }`.
  - Staleness: `segStale(seg, s)`, `staleText(changes)`.
  - Blockers and the bottom bar: `danglingRef(prompt, count)`, `type Blocker`, `segBlocker(seg, o)`, `genNote(o)`.
  - 音色: `type BindRow`, `voiceBindRows(seg, resources)`, `addRefBlock(seg, r, resources, subjects)`, `voiceFull(seg, picId, resources, subjects)`.
  - Materials and packs: `type ResUse`, `resourceUses(resId, videos, segments, resources)`, `packOrder(packs, linked)`.
  - Navigation: `type Target`, `targetHref(t)`.
  - 任务: `type TaskRow`, `taskRows(s)`, `type HistAction`, `type HistRow`, `timeLabel(at, now)`, `historyRows(s, now)`.
  - Toasts: `type Notice`, `newNotices(seen, s, meId)`.
  - Export: `type ExportRow`, `exportRows(video, segs) → { rows, chosen, totalSec, blocked, skippedStale }`.
- Ruling, export: the server refuses takes whose size or Motion / Refine signature no longer match (`startExport`). So the export sheet skips 「设置已改」 segments instead of exporting their old takes, which the design's 「已修改 · 用旧成片」 wanted.

- [ ] **Step 1: Write the failing tests** `src/components/mobile/mvm.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { rewriteInputs } from "@/lib/rewrite-inputs";
import type { ActiveJob, ExportRun, HistoryJob, Pack, Resource, Segment, Video } from "@/lib/types";
import { DEF_MOTION, DEF_REFINE, segSig } from "@/lib/video-settings";
import { outputLabel } from "../vm";
import {
  addRefBlock, danglingRef, exportRows, genNote, historyRows, newNotices, packOrder, resourceUses, segBlocker, segStale, segView,
  staleText, targetHref, taskRows, videoCard, videoQuota, voiceBindRows, voiceFull, type SegView,
} from "./mvm";

const V: Video = { id: "v1", name: "雨夜追踪 · 预告片", ratio: "16:9", res: "720P", ownerId: "u1", createdAt: 1, packIds: ["p1"], motion: DEF_MOTION, refine: DEF_REFINE };
const P: Pack = { id: "p1", name: "角色 · 阿离", description: "", ownerId: "u1", createdAt: 1 };
let sn = 0;
const seg = (o: Partial<Segment> = {}): Segment => ({
  id: `s${++sn}`, videoId: "v1", position: sn, name: `片段${sn}`, mode: "text", model: "standard", durationSec: 5, prompt: "", rewrite: null,
  firstRes: null, lastRes: null, refs: [], status: "draft", stopped: false, outputFile: null, thumb: null, faceFix: false, sharpen: false, motion: false,
  genRatio: null, genRes: null, genDims: null, genSig: null, error: null, jobId: null, seed: null, takeId: null, subj: [], genPost: null, genBaseDims: null,
  genFps: null, refVoice: {}, swDismiss: false, ...o,
});
/** A finished take that matches the video at `index`. */
const done = (index: number, o: Partial<Segment> = {}): Segment => {
  const s = seg({ status: "done", outputFile: "files/t.mp4", position: index, ...o });
  return { ...s, genDims: outputLabel(V), genSig: segSig(V, s, index) };
};
const res = (id: string, type: Resource["type"], o: Partial<Resource> = {}): Resource => ({
  id, packId: "p1", type, source: "upload", name: type === "voice" ? `阿离 · ${id}` : `${id}.png`, file: `files/${id}`, thumb: null, width: null, height: null,
  durationSec: null, status: "ready", meta: {}, jobId: null, createdAt: 1, description: type === "voice" ? "清冷女声" : "", ...o,
});
const job = (o: Partial<ActiveJob> = {}): ActiveJob => ({
  id: "j1", kind: "segment", targetId: "s1", promptId: "p", status: "queued", progress: 0, samplerNode: null, workflowName: "wf", label: "片段", whereLabel: "雨夜追踪",
  remoteInputs: [], meta: { durationSec: 5 }, error: null, ownerId: "u1", comfyUrl: null, createdAt: 1, startedAt: null, finishedAt: null, queuePos: 1, ...o,
});
const exp = (o: Partial<ExportRun>): ExportRun => ({ id: "e1", videoId: "v1", status: "done", progress: 100, file: "exports/x.mp4", error: null, createdAt: 1, ...o });

describe("mvm — 额度与片段状态", () => {
  it("额度: my queued and running segments and 后处理 hold their seconds; others' jobs and images do not", () => {
    const jobs = [job({ meta: { durationSec: 5 } }), job({ kind: "post", meta: { durationSec: 8 } }), job({ ownerId: "u2", meta: { durationSec: 10 } }), job({ kind: "image", meta: {} })];
    expect(videoQuota({ id: "u1", quotaVideoSec: 300 }, 275.6, jobs)).toEqual({ quota: 300, used: 276, reserved: 13, remaining: 11 });
    expect(videoQuota({ id: "u1", quotaVideoSec: 300 }, 299, jobs).remaining).toBe(0);
  });

  it("segment states: 排队 · 第 n 位, 生成中 n%, 已完成 (· 已修改), 失败, 草稿 / 已终止", () => {
    const s = seg({ id: "s1", status: "running" });
    expect(segView(s, V, 0, [job({ queuePos: 2 })])).toMatchObject({ k: "queued", label: "排队 · 第 2 位", queuePos: 2, jobId: "j1" });
    expect(segView(s, V, 0, [job({ status: "running", queuePos: 0, progress: 37.6 })])).toMatchObject({ k: "running", label: "生成中 38%", progress: 38 });
    expect(segView(s, V, 0, [])).toMatchObject({ k: "running", label: "生成中 0%" });
    const d = done(1, { id: "s1" });
    expect(segView(d, V, 1, [])).toMatchObject({ k: "done", label: "已完成", modified: false });
    expect(segView({ ...d, motion: true }, V, 1, [])).toMatchObject({ k: "done", label: "已完成 · 已修改", modified: true });
    expect(segView(seg({ status: "failed" }), V, 0, []).label).toBe("失败");
    expect(segView(seg(), V, 0, []).label).toBe("草稿");
    expect(segView(seg({ stopped: true }), V, 0, []).label).toBe("已终止");
  });

  it("video card: the strip in segment order, totals and how many are generating", () => {
    const segs = [done(0, { id: "a" }), seg({ id: "b", position: 1, durationSec: 8, status: "running" }), seg({ id: "c", position: 2 }), seg({ id: "x", videoId: "v2" })];
    const c = videoCard(V, segs, [job({ targetId: "b", status: "running", queuePos: 0, progress: 40 })], [P]);
    expect(c.strip).toEqual([{ k: "done", progress: 0, sec: 5 }, { k: "running", progress: 40, sec: 8 }, { k: "draft", progress: 0, sec: 5 }]);
    expect(c).toMatchObject({ summary: "3 个片段 · 0:18 · 完成 1/3", generating: 1, packs: "角色 · 阿离", done: 1, total: 3, totalSec: 18 });
    expect(videoCard({ ...V, packIds: [] }, [], [], [P])).toMatchObject({ summary: "还没有片段", packs: "未关联资源包", generating: 0 });
  });
});

describe("mvm — 片段编辑", () => {
  it("改写稿已过期 as the server judges it, including an edited 原文; the reasons in the design's words", () => {
    const resources = [res("r1", "image"), res("vo1", "voice")];
    const s = seg({ mode: "ref", refs: ["r1"], refVoice: { r1: "vo1" }, prompt: "@1 回头" });
    const withRw = { ...s, rewrite: { text: "t", model: "m", meta: "m", warnings: [], use: "rw" as const, inputs: rewriteInputs(s, [], false, ["r1:vo1:清冷女声"]) } };
    expect(segStale(withRw, { segments: [withRw], subjects: [], resources })).toEqual([]);
    const edited = { ...withRw, prompt: "@1 回头看" };
    expect(segStale(edited, { segments: [edited], subjects: [], resources })).toEqual(["原文"]);
    expect(segStale(withRw, { segments: [withRw], subjects: [], resources: [res("r1", "image"), res("vo1", "voice", { description: "清冷女声，偏低" })] })).toEqual(["音色"]);
    expect(segStale(s, { segments: [s], subjects: [], resources })).toEqual([]);
    expect(staleText(["模式", "原文", "片段素材", "音色"])).toBe("模式已切换、原文已修改、引用素材已变化、音色已变化");
  });

  it("generation blockers: missing materials, a dangling @n, the 768p floor, an empty prompt", () => {
    const o = { resources: [res("r1", "image"), res("r2", "image", { status: "generating" })], subjects: 0, opensOnPrev: false, rewriteOn: true, resIssue: null };
    expect(danglingRef("@1 看向 @3", 2)).toBe(3);
    expect(danglingRef("@1 和 ＠２", 2)).toBeNull();
    expect(danglingRef("@0", 2)).toBe(0);
    expect(segBlocker(seg({ mode: "ref" }), o)).toEqual({ text: "先添加引用素材", danger: false });
    expect(segBlocker(seg({ mode: "ref", refs: ["r1", "gone"] }), o)).toEqual({ text: "有素材已被删除，先移除", danger: true });
    expect(segBlocker(seg({ mode: "ref", refs: ["r1", "r2"] }), o)?.text).toBe("素材还在生成中…");
    expect(segBlocker(seg({ mode: "ref", refs: ["r1"], prompt: "@1 走向 @2" }), o)).toEqual({ text: "提示词里的 @2 没有对应素材", danger: true });
    const rw = { text: "<Picture 1> walks", model: "m", meta: "", warnings: [], use: "rw" as const };
    expect(segBlocker(seg({ mode: "ref", refs: ["r1"], prompt: "@1 走向 @2", rewrite: rw }), o)).toBeNull(); // the rewrite is what is sent
    expect(segBlocker(seg({ mode: "ref", refs: ["r1"], prompt: "@1 走向 @2", rewrite: rw }), { ...o, rewriteOn: false })?.text).toBe("提示词里的 @2 没有对应素材");
    expect(segBlocker(seg({ mode: "frames" }), o)?.text).toBe("先选择首帧");
    expect(segBlocker(seg({ mode: "frames" }), { ...o, opensOnPrev: true })).toBeNull();
    expect(segBlocker(seg({ mode: "frames", firstRes: "gone" }), o)).toEqual({ text: "首帧图片已删除，请重选", danger: true });
    expect(segBlocker(seg({ mode: "text", prompt: " " }), o)?.text).toBe("先写提示词");
    const floor = "「Fast · 引用」是 768p 模型，分辨率需不低于 0.6MP";
    expect(segBlocker(seg({ mode: "text", prompt: "雨夜" }), { ...o, resIssue: floor })).toEqual({ text: "分辨率不够 · 去电脑端调整分辨率", detail: floor, danger: true });
  });

  it("the bottom bar: cost and what is left, over quota, generating, blocked", () => {
    const quota = { quota: 300, used: 276, reserved: 13, remaining: 11 };
    const idle: SegView = { k: "draft", label: "草稿", progress: 0, queuePos: null, modified: false, jobId: null };
    const base = { view: idle, blocker: null, dur: 5, quota, requested: false, model: "MiniMax H3", workflow: "H3 · 参考生视频", rw: "none" as const };
    expect(genNote(base)).toEqual({ note1: "消耗 5 秒 · 剩余 11 秒", note2: "MiniMax H3 · H3 · 参考生视频", tone: "normal", over: false });
    expect(genNote({ ...base, rw: "stale" }).note2).toBe("MiniMax H3 · H3 · 参考生视频 · 改写稿已过期");
    expect(genNote({ ...base, dur: 15 })).toEqual({ note1: "额度不足 · 本月剩余 11 秒", note2: "可缩短时长，或向管理员申请额度", tone: "danger", over: true });
    expect(genNote({ ...base, dur: 15, requested: true }).note2).toBe("已申请，管理员处理后即可生成；也可缩短时长");
    expect(genNote({ ...base, view: { ...idle, k: "queued", queuePos: 2 } }).note1).toBe("排队中 · 第 2 位");
    expect(genNote({ ...base, view: { ...idle, k: "running", progress: 38 } })).toMatchObject({ note1: "生成中 38%", note2: "已预占 5 秒 · MiniMax H3 · H3 · 参考生视频" });
    expect(genNote({ ...base, blocker: { text: "先写提示词", danger: false } })).toMatchObject({ note1: "先写提示词", tone: "muted", over: false });
    expect(genNote({ ...base, view: { ...idle, k: "done", modified: true } }).note2).toBe("成片基于修改前的参数 · MiniMax H3 · H3 · 参考生视频");
  });

  it("音色绑定: each picture's 音色 and each 音色 reference with its <Audio N>; the note under it", () => {
    const resources = [res("r1", "image", { name: "阿离_正面.png" }), res("a1", "audio", { name: "雨声.wav" }), res("vo2", "voice", { name: "旁白 · 沉稳男声" }), res("r2", "image", { name: "黑伞.png" }), res("vo1", "voice", { name: "阿离 · 清冷女声" })];
    const s = seg({ mode: "ref", refs: ["r1", "a1", "vo2", "r2"], refVoice: { r1: "vo1" } });
    const b = voiceBindRows(s, resources);
    expect(b.rows).toEqual([
      { at: "@1", who: "阿离_正面", to: "清冷女声", audio: "Audio 1", ok: true },
      { at: "@3", who: "画外", to: "沉稳男声", audio: "Audio 3", ok: true },
    ]);
    expect(b).toMatchObject({ show: true, note: "未选音色的人物由 H3 自动配音。" });
    const gone = voiceBindRows({ ...s, refVoice: { r1: "vo9", r2: "vo1" } }, resources);
    expect(gone.rows[0]).toEqual({ at: "@1", who: "阿离_正面", to: "音色已删除 · H3 自动配音", audio: "", ok: false });
    expect(gone.note).toBe("改写时会把这些音色描述写进提示词。");
    expect(voiceBindRows(seg({ mode: "ref", refs: ["a1"] }), resources)).toMatchObject({ show: false, rows: [], note: "本片段没有音色引用，人声由 H3 自动配音。在人物图片下方选择音色。" });
  });

  it("reference limits: 9 in all (pictures' 音色 included), 3 audio, 3 videos", () => {
    const imgs = Array.from({ length: 8 }, (_, i) => res(`i${i}`, "image"));
    const resources = [...imgs, res("a1", "audio"), res("a2", "audio"), res("a3", "audio"), res("vo1", "voice"), res("v1", "video"), res("v2", "video"), res("v3", "video"), res("v4", "video")];
    expect(addRefBlock(seg({ mode: "ref", refs: imgs.map((r) => r.id), refVoice: { i0: "vo1" } }), res("x", "image"), resources, 0)).toBe("最多 9 个引用素材");
    expect(addRefBlock(seg({ mode: "ref", refs: ["a1", "a2", "a3"] }), res("vo1", "voice"), resources, 0)).toBe("音频位已满（3 段），先移除一段音频");
    expect(addRefBlock(seg({ mode: "ref", refs: ["v1", "v2", "v3"] }), res("v4", "video"), resources, 0)).toBe("最多引用 3 段视频");
    expect(addRefBlock(seg({ mode: "ref", refs: ["i0"] }), res("a1", "audio"), resources, 0)).toBeNull();
    expect(voiceFull(seg({ mode: "ref", refs: ["i0", "a1", "a2", "a3"] }), "i0", resources, 0)).toBe("本片段音频位已满（3 段）。先移除一段音频素材，再给这个人物选音色。");
    expect(voiceFull(seg({ mode: "ref", refs: ["i0", "a1", "a2", "a3"], refVoice: { i0: "vo1" } }), "i0", resources, 0)).toBeNull(); // changing its own is fine
  });

  it("where a material is used: 引用 @n, 首帧 / 尾帧, a picture's 音色", () => {
    const resources = [res("r1", "image", { name: "阿离_正面.png" }), res("vo1", "voice")];
    const segs = [
      seg({ id: "a", position: 0, name: "阿离登场", mode: "ref", refs: ["x", "r1"], refVoice: { r1: "vo1" } }),
      seg({ id: "b", position: 1, name: "街口推进", mode: "frames", lastRes: "r1" }),
      seg({ id: "c", position: 2, mode: "text", refs: ["r1"] }),
    ];
    expect(resourceUses("r1", [V], segs, resources)).toEqual([
      { title: "雨夜追踪 · 01 阿离登场", how: "引用 @2", videoId: "v1", segId: "a" },
      { title: "雨夜追踪 · 02 街口推进", how: "尾帧", videoId: "v1", segId: "b" },
    ]);
    expect(resourceUses("vo1", [V], segs, resources)).toEqual([{ title: "雨夜追踪 · 01 阿离登场", how: "@2 阿离_正面 的音色", videoId: "v1", segId: "a" }]);
  });
});

describe("mvm — 任务", () => {
  it("进行中: the queue in ComfyUI's order with what each is, then running exports", () => {
    const s1 = seg({ id: "s1", position: 0, name: "回头特写", mode: "ref", durationSec: 8 });
    const rows = taskRows({
      segments: [s1], videos: [V], resources: [res("r9", "image", { name: "阿离_雨中.png" })],
      jobs: [job({ id: "j2", targetId: "r9", kind: "image", queuePos: 2, whereLabel: "角色 · 阿离" }), job({ id: "j1", status: "running", queuePos: 0, progress: 41.2, meta: { durationSec: 8, mode: "ref" } })],
      exports: [exp({ status: "running", progress: 30, file: null })],
    });
    expect(rows).toEqual([
      { key: "j1", jobId: "j1", title: "01 回头特写", sub: "片段 · 雨夜追踪 · 8 秒 · 引用", icon: "film", head: true, progress: 41, wait: null, to: { k: "seg", videoId: "v1", segId: "s1" } },
      { key: "j2", jobId: "j2", title: "阿离_雨中.png", sub: "AI 生成图片 · 角色 · 阿离", icon: "image", head: false, progress: 0, wait: "排队中 · 第 2 位", to: { k: "res", packId: "p1" } },
      { key: "e1", jobId: null, title: "雨夜追踪 · 预告片.mp4", sub: "导出拼接", icon: "download", head: true, progress: 30, wait: null, to: { k: "video", videoId: "v1" } },
    ]);
  });

  it("最近: ended jobs and exports of the last 3 days, latest first, with 重试 / 查看 / 下载", () => {
    const at = (h: number, m: number, day = 26) => new Date(2026, 9, day, h, m).getTime();
    const hj = (o: Partial<HistoryJob>): HistoryJob => ({ id: "h", kind: "segment", label: "片段", whereLabel: "雨夜追踪", targetId: "s6", status: "success", error: null, finishedAt: at(9, 0), ownerId: "u1", ...o });
    const rows = historyRows({
      segments: [seg({ id: "s3", position: 2, name: "阿离登场" }), seg({ id: "s6", position: 5, name: "片尾标题" })], videos: [V], packs: [P],
      resources: [res("r9", "image", { name: "阿离_奔跑.png" })],
      history: [
        hj({ id: "h1", status: "error", error: "ComfyUI 节点超时", finishedAt: at(9, 12) }), hj({ id: "h2", targetId: "s3", finishedAt: at(8, 47) }),
        hj({ id: "h3", kind: "image", targetId: "r9", finishedAt: at(20, 5, 25) }), hj({ id: "h4", targetId: "gone", label: "旧片段", status: "cancelled", finishedAt: at(7, 0) }),
      ],
      exports: [exp({ id: "e1", createdAt: at(9, 30) }), exp({ id: "e0", file: "exports/old.mp4", createdAt: at(9, 0, 20) })],
    }, at(10, 0));
    expect(rows.map((x) => [x.title, x.sub, x.time, x.actLabel])).toEqual([
      ["雨夜追踪 · 预告片.mp4", "导出完成", "09:30", "下载"],
      ["02 片尾标题", "生成失败 · ComfyUI 节点超时", "09:12", "重试"],
      ["01 阿离登场", "片段 · 雨夜追踪 · 预告片", "08:47", "查看"],
      ["旧片段", "已终止", "07:00", ""],
      ["阿离_奔跑.png", "AI 生成图片 · 角色 · 阿离", "昨天", "查看"],
    ]);
    expect(rows[0].act).toEqual({ k: "download", file: "exports/x.mp4", name: "雨夜追踪 · 预告片.mp4" });
    expect(rows[1]).toMatchObject({ failed: true, act: { k: "retry", segId: "s6", to: { k: "seg", videoId: "v1", segId: "s6" } } });
    expect(rows[4].act).toEqual({ k: "open", to: { k: "res", packId: "p1", resId: "r9" } });
  });

  it("completion toasts: only my jobs that ended since the last poll; stopped ones and others' say nothing", () => {
    const hj = (o: Partial<HistoryJob>): HistoryJob => ({ id: "h", kind: "segment", label: "片段", whereLabel: "", targetId: "s3", status: "success", error: null, finishedAt: 1, ownerId: "u1", ...o });
    const s = {
      segments: [seg({ id: "s3", position: 0, name: "阿离登场" })], videos: [V], packs: [P], resources: [res("r9", "image", { name: "阿离_奔跑.png" })],
      history: [hj({ id: "a" }), hj({ id: "b", status: "error" }), hj({ id: "c", ownerId: "u2" }), hj({ id: "d", status: "cancelled" }), hj({ id: "e", kind: "image", targetId: "r9" }), hj({ id: "old" })],
    };
    expect(newNotices(new Set(["old"]), s, "u1")).toEqual([
      { text: "01 阿离登场 生成完成", to: { k: "seg", videoId: "v1", segId: "s3" } },
      { text: "01 阿离登场 生成失败", to: { k: "seg", videoId: "v1", segId: "s3" } },
      { text: "「阿离_奔跑.png」已存入角色 · 阿离", to: { k: "res", packId: "p1", resId: "r9" } },
    ]);
  });
});

describe("mvm — 导出与导航", () => {
  it("导出拼接: finished takes that match the video; changed, unfinished and running ones are skipped", () => {
    const a = done(0, { id: "a", name: "城市俯瞰" }), b = { ...done(1, { id: "b", name: "街口推进", durationSec: 8 }), motion: true };
    const x = exportRows(V, [a, b, seg({ id: "c", position: 2, name: "巷口追逐", status: "running" }), seg({ id: "d", position: 3, name: "片尾" })]);
    expect(x.rows.map((r) => [r.idx, r.name, r.ok, r.note])).toEqual([["01", "城市俯瞰", true, "5 秒"], ["02", "街口推进", false, "设置已改 · 跳过"], ["03", "巷口追逐", false, "生成中 · 跳过"], ["04", "片尾", false, "未完成 · 跳过"]]);
    expect(x).toMatchObject({ totalSec: 5, blocked: null, skippedStale: 1 });
    expect(x.chosen.map((s) => s.id)).toEqual(["a"]);
    expect(exportRows(V, [a, { ...done(1, { id: "e" }), genFps: 48 }]).blocked).toBe("片段帧率不一致（部分做过插帧），请在电脑端选择片段导出");
    expect(exportRows(V, []).blocked).toBe("还没有可导出的片段");
  });

  it("links and pack order", () => {
    expect(targetHref({ k: "seg", videoId: "v1", segId: "s3" })).toBe("/mobile/v/v1/s/s3");
    expect(targetHref({ k: "res", packId: "p1", resId: "r9" })).toBe("/mobile/packs/p1?res=r9");
    expect(targetHref({ k: "video", videoId: "v1" })).toBe("/mobile/v/v1");
    expect(packOrder([P, { ...P, id: "p2" }, { ...P, id: "p3" }], ["p3"]).map((p) => p.id)).toEqual(["p3", "p1", "p2"]);
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm vitest run src/components/mobile/mvm.test.ts`
Expected: FAIL. `./mvm` cannot be resolved.

- [ ] **Step 3: Implement** `src/components/mobile/mvm.ts`

```ts
import { clock } from "@/lib/dims";
import { MODE_LABEL } from "@/lib/labels";
import { MAX_AUDIO_REFS, voiceSig } from "@/lib/ref-voices";
import { rewriteChanges } from "@/lib/rewrite-inputs";
import type { ActiveJob, AppState, HistoryJob, Pack, Resource, Segment, User, Video } from "@/lib/types";
import { connects } from "@/lib/video-settings";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";
import { effectivePrompt } from "../videos/pick";
import { segIndex, segmentJobs, segSubjects, segVoices, staleReason, voiceShort } from "../vm";

/**
 * What the phone screens (员工移动端, design EmployeeMobileApp 2026-10-26) derive from AppState. Server rules are the
 * desktop's (vm.ts, pick.ts, lib); this adds the design's wording and grouping.
 */

/** 「雨夜追踪 · 预告片」 → 雨夜追踪. */
export const videoShort = (name: string): string => name.split(" · ")[0];
const baseName = (name: string): string => name.replace(/\.[^.]+$/, "");
export const videoSegs = (segs: Segment[], videoId: string): Segment[] => segs.filter((s) => s.videoId === videoId).sort((a, b) => a.position - b.position);

/** 本月视频额度: what my queued and running generations hold, and what is left. Others' jobs (an admin's 全部) do not count. */
export function videoQuota(me: Pick<User, "id" | "quotaVideoSec">, usedSec: number, jobs: Pick<ActiveJob, "ownerId" | "kind" | "meta">[]) {
  const reserved = jobs.filter((j) => j.ownerId === me.id && (j.kind === "segment" || j.kind === "post")).reduce((a, j) => a + (j.meta.durationSec ?? 0), 0);
  const used = Math.round(usedSec);
  return { quota: me.quotaVideoSec, used, reserved, remaining: Math.max(0, me.quotaVideoSec - used - reserved) };
}
export type Quota = ReturnType<typeof videoQuota>;

export type SegKind = "draft" | "queued" | "running" | "done" | "failed";
export type SegView = { k: SegKind; label: string; progress: number; queuePos: number | null; modified: boolean; jobId: string | null };
/**
 * A segment's state (design stView): 草稿 / 排队 · 第 n 位 / 生成中 n% / 已完成 (· 已修改) / 失败. 已修改: the take no
 * longer matches the video's size or the Motion / Refine settings (staleReason), so export skips it.
 */
export function segView(seg: Segment, video: Video, index: number, jobs: ActiveJob[]): SegView {
  const [job] = segmentJobs(jobs, seg.id);
  const base = { progress: 0, queuePos: null, modified: false, jobId: job?.id ?? null };
  if (job && job.status !== "running" && job.queuePos !== 0) return { ...base, k: "queued", label: job.queuePos ? `排队 · 第 ${job.queuePos} 位` : "排队中", queuePos: job.queuePos };
  if (job || seg.status === "running") {
    const progress = Math.round(job?.progress ?? 0);
    return { ...base, k: "running", label: `生成中 ${progress}%`, progress, queuePos: 0 };
  }
  if (seg.status === "done") {
    const modified = staleReason(seg, video, index) !== null;
    return { ...base, k: "done", label: modified ? "已完成 · 已修改" : "已完成", progress: 100, modified };
  }
  if (seg.status === "failed") return { ...base, k: "failed", label: "失败" };
  return { ...base, k: "draft", label: seg.stopped ? "已终止" : "草稿" };
}

/** A video card (design 视频列表): its segments' states in order, totals, linked packs and how many are generating. */
export function videoCard(video: Video, segs: Segment[], jobs: ActiveJob[], packs: Pack[]) {
  const ordered = videoSegs(segs, video.id);
  const views = ordered.map((s, i) => segView(s, video, i, jobs));
  const totalSec = ordered.reduce((a, s) => a + s.durationSec, 0);
  const done = ordered.filter((s) => s.status === "done").length, total = ordered.length;
  const names = video.packIds.map((id) => packs.find((p) => p.id === id)?.name).filter((x): x is string => !!x);
  return {
    strip: views.map((v, i) => ({ k: v.k, progress: v.k === "running" ? v.progress : 0, sec: ordered[i].durationSec })),
    summary: total ? `${total} 个片段 · ${clock(totalSec)} · 完成 ${done}/${total}` : "还没有片段",
    generating: views.filter((v) => v.k === "running" || v.k === "queued").length,
    packs: names.length ? names.join("、") : "未关联资源包",
    done, total, totalSec,
  };
}

/** 改写稿已过期 as the server judges it on 生成 (segmentRewriteChanges): what changed since the rewrite. */
export function segStale(seg: Segment, s: Pick<AppState, "segments" | "subjects" | "resources">): string[] {
  if (!seg.rewrite) return [];
  const index = videoSegs(s.segments, seg.videoId).findIndex((x) => x.id === seg.id);
  return rewriteChanges(seg, segSubjects(seg, s.subjects).map((j) => j.resId), connects(seg, index), voiceSig(segVoices(seg, s.resources)));
}
const STALE: Record<string, string> = { 模式: "模式已切换", 原文: "原文已修改", 片段素材: "引用素材已变化", 全局主体: "全局主体已变化", 首帧: "首帧已更换", 尾帧: "尾帧已更换", 衔接: "Motion 衔接已变化", 音色: "音色已变化" };
export const staleText = (changes: string[]): string => changes.map((c) => STALE[c] ?? `${c}已变化`).join("、");

const REF = /[@＠]([0-9０-９]+)/g;
/** The first @n in the prompt with no material behind it (closure 01), or null. */
export function danglingRef(prompt: string, count: number): number | null {
  for (const m of prompt.matchAll(REF)) {
    const n = Number(m[1].replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10)));
    if (n < 1 || n > count) return n;
  }
  return null;
}

export type Blocker = { text: string; detail?: string; danger: boolean };
/**
 * Why the segment cannot be generated yet (design invalidOf), or null. The server checks the same on submit, except
 * a dangling @n, which only the phone stops (it would reach H3 as a literal "@3").
 */
export function segBlocker(seg: Segment, o: { resources: Resource[]; subjects: number; opensOnPrev: boolean; rewriteOn: boolean; resIssue: string | null }): Blocker | null {
  if (o.resIssue) return { text: "分辨率不够 · 去电脑端调整分辨率", detail: o.resIssue, danger: true };
  const res = (id: string | null) => (id ? o.resources.find((r) => r.id === id) : undefined);
  if (seg.mode === "ref") {
    if (!seg.refs.length && !o.subjects) return { text: "先添加引用素材", danger: false };
    if (seg.refs.some((id) => !res(id))) return { text: "有素材已被删除，先移除", danger: true };
    if (seg.refs.some((id) => res(id)!.status !== "ready")) return { text: "素材还在生成中…", danger: false };
    const sendsRewrite = o.rewriteOn && seg.rewrite?.use === "rw" && !!seg.rewrite.text.trim();
    const bad = sendsRewrite ? null : danglingRef(seg.prompt, o.subjects + seg.refs.length);
    return bad === null ? null : { text: `提示词里的 @${bad} 没有对应素材`, danger: true };
  }
  if (seg.mode === "frames") {
    if (!seg.firstRes && !o.opensOnPrev) return { text: "先选择首帧", danger: false };
    const first = res(seg.firstRes);
    if (seg.firstRes && !first) return { text: "首帧图片已删除，请重选", danger: true };
    if (first && first.status !== "ready") return { text: "首帧还在生成中…", danger: false };
    if (seg.lastRes && !res(seg.lastRes)) return { text: "尾帧图片已删除，重选或移除", danger: true };
    return null;
  }
  return effectivePrompt(seg, o.rewriteOn).trim() ? null : { text: "先写提示词", danger: false };
}

/** The segment page's bottom bar (design ed.note1 / note2), and whether the length passes what is left (申请额度). */
export function genNote(o: { view: SegView; blocker: Blocker | null; dur: number; quota: Quota; requested: boolean; model: string; workflow: string; rw: "none" | "rw" | "stale" }): { note1: string; note2: string; tone: "danger" | "muted" | "normal"; over: boolean } {
  const tail = `${o.model} · ${o.workflow}${o.rw === "rw" ? " · 改写稿" : o.rw === "stale" ? " · 改写稿已过期" : ""}`;
  if (o.view.k === "running" || o.view.k === "queued") {
    const note1 = o.view.k === "queued" ? (o.view.queuePos ? `排队中 · 第 ${o.view.queuePos} 位` : "排队中") : `生成中 ${o.view.progress}%`;
    return { note1, note2: `已预占 ${o.dur} 秒 · ${tail}`, tone: "normal", over: false };
  }
  if (o.blocker) return { note1: o.blocker.text, note2: o.blocker.detail ?? tail, tone: o.blocker.danger ? "danger" : "muted", over: false };
  if (o.dur > o.quota.remaining) {
    return { note1: `额度不足 · 本月剩余 ${o.quota.remaining} 秒`, note2: o.requested ? "已申请，管理员处理后即可生成；也可缩短时长" : "可缩短时长，或向管理员申请额度", tone: "danger", over: true };
  }
  return { note1: `消耗 ${o.dur} 秒 · 剩余 ${o.quota.remaining} 秒`, note2: `${o.view.modified ? "成片基于修改前的参数 · " : ""}${tail}`, tone: "normal", over: false };
}

export type BindRow = { at: string; who: string; to: string; audio: string; ok: boolean };
const LEFT_OUT = { deleted: "音色已删除 · H3 自动配音", audFull: "音频位已满 · H3 自动配音", totFull: "引用已满 · H3 自动配音" } as const;
/** 音色绑定 · 写入提示词 (design ed.vbind): each picture with a 音色 and each 音色 among the references, with its <Audio N>. */
export function voiceBindRows(seg: Segment, resources: Resource[]): { rows: BindRow[]; note: string; show: boolean } {
  const rv = segVoices(seg, resources);
  const rows: BindRow[] = [];
  let images = 0;
  seg.refs.forEach((id, i) => {
    const r = resources.find((x) => x.id === id);
    if (!r) return;
    const at = `@${i + 1}`;
    if (r.type === "voice") rows.push({ at, who: "画外", to: voiceShort(r.name), audio: `Audio ${rv.audios.find((a) => a.refId === id)!.audio}`, ok: true });
    if (r.type !== "image") return;
    images++;
    const s = rv.states[id];
    if (s) rows.push(s.state === "on" ? { at, who: baseName(r.name), to: voiceShort(s.voice!.name), audio: `Audio ${s.audio}`, ok: true } : { at, who: baseName(r.name), to: LEFT_OUT[s.state], audio: "", ok: false });
  });
  const bound = Object.keys(rv.states).length;
  const note = !rows.length ? "本片段没有音色引用，人声由 H3 自动配音。在人物图片下方选择音色。" : bound < images ? "未选音色的人物由 H3 自动配音。" : "改写时会把这些音色描述写进提示词。";
  return { rows, note, show: seg.mode === "ref" && images > 0 };
}

/** Why another material cannot join the 引用 (design toggleRef): 9 references in all, a picture's 音色 included; 3 audio; 3 videos. */
export function addRefBlock(seg: Segment, r: Resource, resources: Resource[], subjects: number): string | null {
  const rv = segVoices(seg, resources);
  if (subjects + rv.total >= MAX_REFS) return `最多 ${MAX_REFS} 个引用素材`;
  if ((r.type === "audio" || r.type === "voice") && rv.audioCount >= MAX_AUDIO_REFS) return `音频位已满（${MAX_AUDIO_REFS} 段），先移除一段音频`;
  if (r.type === "video" && seg.refs.filter((id) => resources.find((x) => x.id === id)?.type === "video").length >= 3) return "最多引用 3 段视频";
  return null;
}
/** Why the picture cannot take a 音色 now (design vs.full); changing one it already has is always allowed. */
export function voiceFull(seg: Segment, picId: string, resources: Resource[], subjects: number): string | null {
  const rv = segVoices(seg, resources);
  if (rv.states[picId]) return null;
  if (rv.audioCount >= MAX_AUDIO_REFS) return `本片段音频位已满（${MAX_AUDIO_REFS} 段）。先移除一段音频素材，再给这个人物选音色。`;
  if (subjects + rv.total >= MAX_REFS) return `本片段引用已满（${MAX_REFS} 个）。先移除一个素材再选音色。`;
  return null;
}

export type ResUse = { title: string; how: string; videoId: string; segId: string };
/** Where a material is used (design usedIn): 引用 @n, 首帧 / 尾帧, or as a picture's 音色. */
export function resourceUses(resId: string, videos: Video[], segments: Segment[], resources: Resource[]): ResUse[] {
  const out: ResUse[] = [];
  for (const v of videos) {
    videoSegs(segments, v.id).forEach((s, i) => {
      const at = { title: `${videoShort(v.name)} · ${segIndex(i)} ${s.name}`, videoId: v.id, segId: s.id };
      if (s.mode === "ref" && s.refs.includes(resId)) return void out.push({ ...at, how: `引用 @${s.refs.indexOf(resId) + 1}` });
      if (s.mode === "frames" && (s.firstRes === resId || s.lastRes === resId)) return void out.push({ ...at, how: s.firstRes === resId ? "首帧" : "尾帧" });
      const pic = s.mode === "ref" ? s.refs.find((id) => s.refVoice[id] === resId) : undefined;
      if (pic) out.push({ ...at, how: `@${s.refs.indexOf(pic) + 1} ${baseName(resources.find((r) => r.id === pic)?.name ?? "")} 的音色` });
    });
  }
  return out;
}

/** 素材面板: the video's linked packs first. */
export const packOrder = (packs: Pack[], linked: string[]): Pack[] => [...packs.filter((p) => linked.includes(p.id)), ...packs.filter((p) => !linked.includes(p.id))];

export type Target = { k: "seg"; videoId: string; segId: string } | { k: "res"; packId: string; resId?: string } | { k: "video"; videoId: string };
export function targetHref(t: Target): string {
  if (t.k === "seg") return `/mobile/v/${t.videoId}/s/${t.segId}`;
  if (t.k === "video") return `/mobile/v/${t.videoId}`;
  return `/mobile/packs/${t.packId}${t.resId ? `?res=${t.resId}` : ""}`;
}
function segAt(s: Pick<AppState, "segments" | "videos">, segId: string): { seg: Segment; video: Video; index: number } | null {
  const seg = s.segments.find((x) => x.id === segId);
  const video = seg && s.videos.find((v) => v.id === seg.videoId);
  return seg && video ? { seg, video, index: videoSegs(s.segments, video.id).findIndex((x) => x.id === seg.id) } : null;
}
const KIND = { segment: "片段", image: "AI 生成图片", tts: "语音", post: "后处理", voice_design: "AI 设计音色" } as const;

export type TaskRow = { key: string; jobId: string | null; title: string; sub: string; icon: string; head: boolean; progress: number; wait: string | null; to: Target | null };
/** 任务 · 进行中 (design tasks): the queue in ComfyUI's order (as the desktop's queueTasks), then running exports. */
export function taskRows(s: Pick<AppState, "jobs" | "segments" | "videos" | "resources" | "exports">): TaskRow[] {
  const rows: TaskRow[] = [...s.jobs].sort((a, b) => (a.queuePos ?? 1e9) - (b.queuePos ?? 1e9) || a.createdAt - b.createdAt).map((j) => {
    const head = j.status === "running" || j.queuePos === 0;
    const base = { key: j.id, jobId: j.id, head, progress: head ? Math.round(j.progress) : 0, wait: head ? null : j.queuePos ? `排队中 · 第 ${j.queuePos} 位` : "排队中" };
    const at = j.kind === "segment" || j.kind === "post" ? segAt(s, j.targetId) : null;
    if (at) {
      const sub = j.kind === "post" ? `后处理 · ${videoShort(at.video.name)}` : `片段 · ${videoShort(at.video.name)} · ${j.meta.durationSec ?? at.seg.durationSec} 秒 · ${MODE_LABEL[j.meta.mode ?? at.seg.mode]}`;
      return { ...base, title: `${segIndex(at.index)} ${at.seg.name}`, sub, icon: "film", to: { k: "seg", videoId: at.video.id, segId: at.seg.id } };
    }
    const r = j.kind === "image" ? s.resources.find((x) => x.id === j.targetId) : undefined;
    if (r) return { ...base, title: r.name, sub: `AI 生成图片 · ${j.whereLabel}`, icon: "image", to: { k: "res", packId: r.packId } };
    return { ...base, title: j.label, sub: `${KIND[j.kind]} · ${j.whereLabel}`, icon: j.kind === "image" ? "image" : j.kind === "segment" || j.kind === "post" ? "film" : "mic", to: null };
  });
  for (const e of s.exports.filter((x) => x.status === "running")) {
    const v = s.videos.find((x) => x.id === e.videoId);
    rows.push({ key: e.id, jobId: null, title: `${v?.name ?? "视频"}.mp4`, sub: "导出拼接", icon: "download", head: true, progress: Math.round(e.progress), wait: null, to: v ? { k: "video", videoId: v.id } : null });
  }
  return rows;
}

const DAY = 86_400_000;
/** When something ended, as the design lists it: 09:12 today, 昨天, else 10月24日. */
export function timeLabel(at: number, now = Date.now()): string {
  const d = new Date(at), t = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(t) - day(d)) / DAY);
  if (diff === 0) return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return diff === 1 ? "昨天" : `${d.getMonth() + 1}月${d.getDate()}日`;
}

export type HistAction = { k: "retry"; segId: string; to: Target } | { k: "open"; to: Target } | { k: "download"; file: string; name: string };
export type HistRow = { key: string; title: string; sub: string; failed: boolean; at: number; time: string; act: HistAction | null; actLabel: string };
/** 任务 · 最近 (design hist): ended jobs and exports of the last 3 days, latest first, each with what its button does. */
export function historyRows(s: Pick<AppState, "history" | "exports" | "segments" | "videos" | "resources" | "packs">, now = Date.now()): HistRow[] {
  const rows: HistRow[] = s.history.map((h): HistRow => {
    const at = h.finishedAt ?? 0;
    const failed = h.status === "error";
    const base = { key: h.id, at, time: timeLabel(at, now), failed };
    const why = failed ? `生成失败 · ${h.error ?? "未知错误"}` : h.status === "cancelled" ? "已终止" : null;
    const p = h.kind === "segment" || h.kind === "post" ? segAt(s, h.targetId) : null;
    if (p) {
      const to: Target = { k: "seg", videoId: p.video.id, segId: p.seg.id };
      const retry = failed && h.kind === "segment";
      return { ...base, title: `${segIndex(p.index)} ${p.seg.name}`, sub: why ?? `${h.kind === "post" ? "后处理" : "片段"} · ${p.video.name}`, act: retry ? { k: "retry", segId: p.seg.id, to } : { k: "open", to }, actLabel: retry ? "重试" : "查看" };
    }
    const r = h.kind === "image" && h.status === "success" ? s.resources.find((x) => x.id === h.targetId) : undefined;
    const pack = r && s.packs.find((x) => x.id === r.packId);
    if (r && pack) return { ...base, title: r.name, sub: `AI 生成图片 · ${pack.name}`, act: { k: "open", to: { k: "res", packId: pack.id, resId: r.id } }, actLabel: "查看" };
    return { ...base, title: h.label, sub: why ?? `${KIND[h.kind]} · ${h.whereLabel}`, act: null, actLabel: "" };
  });
  for (const e of s.exports) {
    if (e.status === "running" || e.createdAt < now - 3 * DAY) continue;
    const v = s.videos.find((x) => x.id === e.videoId);
    const name = `${v?.name ?? "视频"}.mp4`;
    const ok = e.status === "done" && !!e.file;
    rows.push({ key: e.id, title: name, sub: e.status === "done" ? "导出完成" : `导出失败 · ${e.error ?? "未知错误"}`, failed: e.status === "failed", at: e.createdAt, time: timeLabel(e.createdAt, now), act: ok ? { k: "download", file: e.file!, name } : null, actLabel: ok ? "下载" : "" });
  }
  return rows.sort((a, b) => b.at - a.at);
}

export type Notice = { text: string; to: Target | null };
/**
 * 任务与通知 (closure 09): my jobs that ended since the last poll, as toasts. `seen` holds the history ids already
 * handled; others' jobs (an admin viewing 全部) and stopped ones say nothing.
 */
export function newNotices(seen: ReadonlySet<string>, s: Pick<AppState, "history" | "segments" | "videos" | "resources" | "packs">, meId: string): Notice[] {
  const out: Notice[] = [];
  for (const h of s.history) {
    if (seen.has(h.id) || h.ownerId !== meId || h.status === "cancelled") continue;
    const ok = h.status === "success";
    if (h.kind === "segment" || h.kind === "post") {
      const p = segAt(s, h.targetId);
      out.push({ text: `${p ? `${segIndex(p.index)} ${p.seg.name}` : h.label} ${h.kind === "post" ? "后处理" : "生成"}${ok ? "完成" : "失败"}`, to: p ? { k: "seg", videoId: p.video.id, segId: p.seg.id } : null });
    } else if (h.kind === "image") {
      const r = s.resources.find((x) => x.id === h.targetId);
      const pack = r && s.packs.find((x) => x.id === r.packId);
      out.push(ok && r && pack ? { text: `「${r.name}」已存入${pack.name}`, to: { k: "res", packId: pack.id, resId: r.id } } : { text: `${h.label} 生成失败`, to: null });
    }
  }
  return out;
}

export type ExportRow = { id: string; idx: string; name: string; ok: boolean; warn: boolean; note: string };
/**
 * 导出拼接 on the phone: every finished take that still matches the video, in order. The server refuses takes whose
 * size or Motion / Refine signature changed (startExport), so those are listed as skipped; mixed frame rates (插帧)
 * are left to the desktop, where takes can be picked.
 */
export function exportRows(video: Video, segs: Segment[]) {
  const chosen: Segment[] = [];
  let skippedStale = 0;
  const rows: ExportRow[] = videoSegs(segs, video.id).map((s, i) => {
    const base = { id: s.id, idx: segIndex(i), name: s.name };
    if (s.status !== "done" || !s.outputFile) return { ...base, ok: false, warn: false, note: s.status === "running" ? "生成中 · 跳过" : "未完成 · 跳过" };
    if (staleReason(s, video, i)) {
      skippedStale++;
      return { ...base, ok: false, warn: true, note: "设置已改 · 跳过" };
    }
    chosen.push(s);
    return { ...base, ok: true, warn: false, note: `${s.durationSec} 秒` };
  });
  const blocked = !chosen.length ? "还没有可导出的片段" : new Set(chosen.map((s) => s.genFps ?? 24)).size > 1 ? "片段帧率不一致（部分做过插帧），请在电脑端选择片段导出" : null;
  return { rows, chosen, totalSec: chosen.reduce((a, s) => a + s.durationSec, 0), blocked, skippedStale };
}
```

- [ ] **Step 4: Run them to verify they pass**

Run: `pnpm vitest run src/components/mobile/mvm.test.ts && pnpm typecheck`
Expected: PASS (13 tests), no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/mobile/mvm.ts src/components/mobile/mvm.test.ts
git commit -m "feat(mobile): what the phone screens derive — quota, states, blockers, tasks, history, export

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 9: The mobile shell — routes, palette, icons, sheets, toasts, 撤销, tab bar

**Files:**
- Modify: `src/components/useAppState.ts` (also return `load`)
- Create: `src/app/mobile/mobile.css`, `src/app/mobile/layout.tsx`
- Create: `src/app/api/mobile/manifest/route.ts`
- Create the pages. Each renders one screen; Tasks 10, 13 and 14 create the screens, and until then each page renders the placeholder below:
  - `src/app/mobile/page.tsx`
  - `src/app/mobile/v/[id]/page.tsx`
  - `src/app/mobile/v/[id]/s/[seg]/page.tsx`
  - `src/app/mobile/packs/page.tsx`
  - `src/app/mobile/packs/[id]/page.tsx`
  - `src/app/mobile/tasks/page.tsx`
  - `src/app/mobile/me/page.tsx`
- Create: `src/components/mobile/MIcon.tsx`, `src/components/mobile/ui.tsx`, `src/components/mobile/shell.tsx`, `src/components/mobile/sheets/SheetHost.tsx`

**Interfaces:**
- Consumes: `videoQuota`, `newNotices`, `targetHref` (Task 8).
- Produces, from `src/components/mobile/shell.tsx`: `MobileShell`, `useM(): M`, `isSegPath(path)`, and the types `Sheet`, `Bind`, `ReturnTo`, `M`. The full `M` type is in Step 4; every later task uses these member names.
- Produces, from `src/components/mobile/MIcon.tsx`: `MIcon({ name, size?, w? })`, `Spin({ size? })`. Names follow the design's IC set: film, pkg, image, video, audio, voice, mic, upload, download, plus, x, play, pause, check, back, fwd, stop, moon, trash, text, frames, ref, loader, info, up, down, arrow, copy, user, warn, sparkle, camera, list, more, logout.
- Produces, from `src/components/mobile/ui.tsx`:
  - visual constants `DANGER`, `TYPE_VIS`, `SEG_VIS`, `chipStyle(bg, fg)`;
  - layout parts `PageTitle`, `TopBar`, `Missing`, `Empty`;
  - controls `Switch`, `MSeg`, `SheetHead`, `ResThumb`, `Badge`;
  - `useDraft(incoming, save, delay?) → { value, set, onFocus, onBlur, settled }`.
- Produces, from `src/components/mobile/sheets/SheetHost.tsx`: `SheetHost`. Later tasks add one import and one line per sheet, marked `{/* sheets */}`.
- Ruling, manifest: Next only takes a `manifest` file at the app root, which would also make the desktop installable. A public route at `/api/mobile/manifest` serves the mobile one, and `/api` is outside the sign-in proxy because browsers fetch manifests without cookies.

- [ ] **Step 1: `useAppState` also returns `load`**

In `src/components/useAppState.ts` change the return line to:
```ts
  return { state, error, refresh, load };
```
(`load` resolves to the new state, which the phone uses right after an upload.)

- [ ] **Step 2: Palette, layout, manifest and pages**

Read `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-viewport.md` (the `viewport` export) and `03-file-conventions/01-metadata/manifest.md` first.

`src/app/mobile/mobile.css`:
```css
/* 员工移动端 (design EmployeeMobileApp, 2026-10-26): its own palette, Nunito and its own dark mode, only under the
   mobile root, so the desktop keeps its look. */
[data-mtheme] {
  color-scheme: light;
  --font-heading: "Nunito", "PingFang SC", "Noto Sans SC", system-ui, sans-serif;
  --font-body: "Nunito", "PingFang SC", "Noto Sans SC", system-ui, sans-serif;
  --font-heading-weight: 700;
  --color-bg: #f2f6fa; --color-surface: #ffffff; --color-text: #24303c; --color-accent: #3d86ca; --color-accent-2: #3d86ca; --color-danger: #b4443c;
  --color-divider: color-mix(in srgb, #24303c 9%, transparent);
  --color-neutral-100: #f5f8fb; --color-neutral-200: #eaeff5; --color-neutral-300: #dbe2ea; --color-neutral-400: #bcc6d2; --color-neutral-500: #98a3b1;
  --color-neutral-600: #77828f; --color-neutral-700: #5a6470; --color-neutral-800: #3f4752; --color-neutral-900: #27303a;
  --color-accent-100: #eef6fd; --color-accent-200: #dcecfa; --color-accent-300: #bfdcf5; --color-accent-400: #94c3ec; --color-accent-500: #69a8e0;
  --color-accent-600: #3276b8; --color-accent-700: #2a659f; --color-accent-800: #235480; --color-accent-900: #1b3f63;
  --shadow-sm: 0 1px 2px rgba(30,60,100,.05), 0 2px 8px rgba(30,60,100,.05);
  --shadow-md: 0 2px 6px rgba(30,60,100,.06), 0 8px 24px rgba(30,60,100,.08);
  --shadow-lg: 0 8px 20px rgba(30,60,100,.08), 0 24px 60px rgba(30,60,100,.14);
}
[data-mtheme="dark"] {
  color-scheme: dark;
  --color-bg: #121820; --color-surface: #1a222c; --color-text: #e6edf4; --color-accent: #69a8e0; --color-accent-2: #69a8e0;
  --color-divider: color-mix(in srgb, #e6edf4 10%, transparent);
  --color-neutral-100: #1d252f; --color-neutral-200: #252e39; --color-neutral-300: #333d4a; --color-neutral-400: #4b5664; --color-neutral-500: #6b7685;
  --color-neutral-600: #909ba8; --color-neutral-700: #b2bcc7; --color-neutral-800: #d2d9e1; --color-neutral-900: #ecf0f4;
  --color-accent-100: #14273a; --color-accent-200: #1a3450; --color-accent-300: #224468; --color-accent-400: #2f72b3; --color-accent-500: #3d86ca;
  --color-accent-600: #69a8e0; --color-accent-700: #94c3ec; --color-accent-800: #bfdcf5; --color-accent-900: #dcecfa;
  --shadow-sm: 0 1px 3px rgba(0,0,0,.35); --shadow-md: 0 6px 20px rgba(0,0,0,.4); --shadow-lg: 0 20px 50px rgba(0,0,0,.5);
}
[data-mtheme="dark"] .btn-primary { color: #11131f; }
[data-mtheme], [data-mtheme] * { scrollbar-width: none; -webkit-tap-highlight-color: transparent; }
[data-mtheme] ::-webkit-scrollbar { display: none; }
[data-mtheme] .btn { border-radius: 8px; font-weight: 700; transition: background .15s, box-shadow .15s; }
[data-mtheme] .btn-primary { box-shadow: 0 2px 8px color-mix(in srgb, var(--color-accent) 30%, transparent); }
[data-mtheme] .btn-secondary { background: var(--color-surface); border-color: var(--color-divider); }
[data-mtheme] .input { border-radius: 8px; background: var(--color-surface); border-color: var(--color-divider); }
/* 16 px keeps iOS from zooming into a focused field. */
[data-mtheme] input, [data-mtheme] textarea, [data-mtheme] select { font-size: 16px; }

.m-root { position: fixed; inset: 0; display: flex; flex-direction: column; background: var(--color-bg); color: var(--color-text); font-family: var(--font-body); font-size: 15px; overflow: hidden; overscroll-behavior: none; }
.m-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.m-link { border: 0; background: none; font: inherit; color: var(--color-accent-700); cursor: pointer; }
.m-card { border: 0; border-radius: 14px; background: var(--color-surface); box-shadow: var(--shadow-sm); text-align: left; font: inherit; color: inherit; cursor: pointer; }
.m-card:active, .m-press:active { transform: scale(.985); }
.m-field { box-sizing: border-box; border: 1px solid var(--color-divider); border-radius: 10px; background: var(--color-surface); color: var(--color-text); font: inherit; }
.m-field:focus { border-color: var(--color-accent); outline: none; }
.m-seg { display: flex; border-radius: 9px; background: var(--color-neutral-200); padding: 3px; gap: 2px; }
.m-seg > button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 30px; border: 0; border-radius: 7px; padding: 6px 12px; background: none; font: inherit; font-size: 14px; font-weight: 600; color: var(--color-neutral-700); white-space: nowrap; cursor: pointer; }
.m-seg > button[aria-pressed="true"] { background: var(--color-surface); color: var(--color-accent-800); box-shadow: var(--shadow-sm); }
.m-chip { flex: none; display: flex; align-items: center; gap: 5px; height: 36px; padding: 0 13px; border-radius: 18px; border: 1px solid var(--color-divider); background: var(--color-surface); color: var(--color-neutral-800); font: inherit; font-size: 13px; font-weight: 700; white-space: nowrap; cursor: pointer; }
.m-chip[aria-pressed="true"] { border-color: var(--color-accent); background: var(--color-accent-100); color: var(--color-accent-800); }
.m-hscroll { display: flex; gap: 6px; overflow-x: auto; margin: 0 -16px; padding: 0 16px; }
@keyframes m-spin { to { transform: rotate(360deg); } }
.m-spin { display: inline-flex; animation: m-spin 1s linear infinite; }
```

`src/app/mobile/layout.tsx`:
```tsx
import type { Metadata, Viewport } from "next";
import { MobileShell } from "@/components/mobile/shell";
import "./mobile.css";

export const metadata: Metadata = {
  title: "H3 视频工坊",
  manifest: "/api/mobile/manifest",
  appleWebApp: { capable: true, title: "H3 视频", statusBarStyle: "default" },
};
/** Phone screens reach under the notch and the home bar; the shell pads by the safe areas. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f2f6fa" };

export default function MobileLayout({ children }: { children: React.ReactNode }) {
  return <MobileShell>{children}</MobileShell>;
}
```

`src/app/api/mobile/manifest/route.ts`:
```ts
/**
 * The 员工移动端 Web App manifest: added to a phone's home screen it opens /mobile full screen. Plain and public on
 * purpose — browsers fetch manifests without cookies, and /api is outside the sign-in redirect.
 */
export function GET(): Response {
  return Response.json(
    { name: "H3 视频工坊", short_name: "H3 视频", start_url: "/mobile", scope: "/mobile", display: "standalone", background_color: "#f2f6fa", theme_color: "#f2f6fa", icons: [] },
    { headers: { "content-type": "application/manifest+json" } },
  );
}
```

Each of the seven page files is a server component that renders one client screen. Until a screen exists, its page renders this placeholder (the later tasks replace it):
```tsx
export default function Page() {
  return null;
}
```

- [ ] **Step 3: `src/components/mobile/MIcon.tsx`** (the design's icon set, lines 736–756)

```tsx
/** The mobile design's icons (EmployeeMobileApp IC), on a 24-unit grid: "r:" a rect, "c:" a circle, else a path. */
const IC: Record<string, string[]> = {
  film: ["r:3,3,18,18", "M7 3v18", "M17 3v18", "M3 7.5h4", "M3 12h18", "M3 16.5h4", "M17 7.5h4", "M17 16.5h4"],
  pkg: ["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z", "M3.3 7 12 12l8.7-5", "M12 22V12"],
  image: ["r:3,3,18,18", "c:9,9,2", "m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"],
  video: ["m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 10.5", "r:2,6,14,12"],
  audio: ["M9 18V5l12-2v13", "c:6,18,3", "c:18,16,3"],
  mic: ["M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v3"],
  upload: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m17 8-5-5-5 5", "M12 3v12"],
  download: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m7 10 5 5 5-5", "M12 15V3"],
  plus: ["M5 12h14", "M12 5v14"], x: ["M18 6 6 18", "m6 6 12 12"], play: ["M7 4l13 8-13 8V4z"], pause: ["M8 5v14", "M16 5v14"],
  check: ["M20 6 9 17l-5-5"], back: ["m15 18-6-6 6-6"], fwd: ["m9 18 6-6-6-6"], stop: ["r:6,6,12,12"],
  moon: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"], trash: ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
  text: ["M4 7V4h16v3", "M9 20h6", "M12 4v16"], frames: ["r:2,6,8,12", "r:14,6,8,12", "M10 12h4"], ref: ["r:3,3,7,7", "r:14,3,7,7", "r:3,14,7,7", "r:14,14,7,7"],
  loader: ["M21 12a9 9 0 1 1-6.2-8.6"], info: ["c:12,12,10", "M12 16v-4", "M12 8h.01"], up: ["m18 15-6-6-6 6"], down: ["m6 9 6 6 6-6"], arrow: ["M5 12h14", "m12 5 7 7-7 7"],
  copy: ["r:8,8,14,14", "M4 16V4a2 2 0 0 1 2-2h10"], user: ["c:12,8,5", "M20 21a8 8 0 0 0-16 0"],
  warn: ["m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3", "M12 9v4", "M12 17h.01"],
  sparkle: ["M12 3l1.9 5.8 5.8 1.9-5.8 1.9L12 18.4l-1.9-5.8-5.8-1.9 5.8-1.9z"],
  camera: ["M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z", "c:12,13,3"],
  list: ["M8 6h13", "M8 12h13", "M8 18h13", "M3 6h.01", "M3 12h.01", "M3 18h.01"], more: ["c:5,12,1", "c:12,12,1", "c:19,12,1"],
  logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"],
};
IC.voice = IC.mic;

export function MIcon({ name, size = 16, w = 1.5 }: { name: string; size?: number; w?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" style={{ display: "block", flex: "none" }} aria-hidden>
      {(IC[name] ?? []).map((d, i) => {
        if (d.startsWith("r:")) {
          const [x, y, width, height] = d.slice(2).split(",");
          return <rect key={i} x={x} y={y} width={width} height={height} rx={1} />;
        }
        if (d.startsWith("c:")) {
          const [cx, cy, r] = d.slice(2).split(",");
          return <circle key={i} cx={cx} cy={cy} r={r} />;
        }
        return <path key={i} d={d} />;
      })}
    </svg>
  );
}

export function Spin({ size = 18 }: { size?: number }) {
  return <span className="m-spin"><MIcon name="loader" size={size} /></span>;
}
```

- [ ] **Step 4: `src/components/mobile/shell.tsx`**

```tsx
"use client";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { MemoryRisk } from "@/lib/comfy/memory";
import type { AppState } from "@/lib/types";
import { downloadUrl } from "@/lib/urls";
import { api } from "../api";
import { useAudio } from "../ui/useAudio";
import { useAppState } from "../useAppState";
import { MIcon, Spin } from "./MIcon";
import { newNotices, targetHref, videoQuota, type Quota } from "./mvm";
import { SheetHost } from "./sheets/SheetHost";

/** A picture in a segment whose 音色 is being chosen: what 录制新音色 binds the new voice to. */
export type Bind = { segId: string; resId: string; at: string; label: string };
/** The bottom sheets (design sheet.k); `back` returns to the sheet that opened this one. */
export type Sheet =
  | { k: "videoMore"; videoId: string }
  | { k: "link"; videoId: string }
  | { k: "export"; videoId: string }
  | { k: "segMore"; segId: string }
  | { k: "stale"; segId: string }
  | { k: "memory"; segId: string; risk: MemoryRisk; orig: boolean }
  | { k: "pick"; segId: string; slot: "ref" | "first" | "last" }
  | { k: "voice"; segId: string; resId: string }
  | { k: "record"; packId: string; bind?: Bind; back?: Sheet }
  | { k: "upload"; packId: string }
  | { k: "preview"; resId: string; back?: Sheet }
  | { k: "quota" };
/** 选音色 → 资源包 (design returnTo): the banner on the pack page that leads back to the segment. */
export type ReturnTo = Bind & { videoId: string; segLabel: string };
type ToastAct = { label: string; fn: () => void };

export type M = {
  state: AppState;
  /** The newest state, also between a refresh and the render that follows it. */
  latest: () => AppState;
  refresh: () => Promise<AppState | null>;
  /** Runs a request: its error as a toast (or `ok` on success), then refreshes either way. */
  run: <T>(p: Promise<T>, ok?: string) => Promise<T | undefined>;
  toast: (text: string, act?: ToastAct) => void;
  sheet: Sheet | null;
  /** Opens a sheet, or replaces the open one; the phone's back gesture closes it. */
  openSheet: (s: Sheet) => void;
  closeSheet: () => void;
  /** While set and returning true, closing the sheet (✕, backdrop, back gesture) is held: the sheet asks first. */
  setGuard: (g: (() => boolean) | null) => void;
  /** Goes to another page, closing any sheet without leaving a history entry behind. */
  go: (href: string) => void;
  hidden: ReadonlySet<string>;
  /** 撤销 for deletes (closure 06): hidden at once, sent when the toast ends (4.5 s) or the page goes away. */
  deferDelete: (o: { id: string; url: string; text: string }) => void;
  arm: string | null;
  /** Two taps to confirm (design armOr): the first arms `key` for 3 s, the second runs `fn`. */
  armOr: (key: string, fn: () => void) => void;
  dark: boolean;
  setDark: (d: boolean) => void;
  returnTo: ReturnTo | null;
  setReturnTo: (r: ReturnTo | null) => void;
  quota: Quota;
  player: ReturnType<typeof useAudio>;
  /** The segment whose AI 改写 is running (one at a time, as in the design). */
  rwBusy: string | null;
  setRwBusy: (id: string | null) => void;
};

const Ctx = createContext<M | null>(null);
export function useM(): M {
  const c = useContext(Ctx);
  if (!c) throw new Error("useM outside MobileShell");
  return c;
}

const THEME_KEY = "h3m-dark";
const TABS = [
  { href: "/mobile", label: "视频", icon: "film" }, { href: "/mobile/packs", label: "资源包", icon: "pkg" },
  { href: "/mobile/tasks", label: "任务", icon: "list" }, { href: "/mobile/me", label: "我的", icon: "user" },
] as const;
const tabOf = (path: string): number => (path.startsWith("/mobile/packs") ? 1 : path.startsWith("/mobile/tasks") ? 2 : path.startsWith("/mobile/me") ? 3 : 0);
/** The segment editor has its own bottom bar instead of the tabs. */
export const isSegPath = (path: string): boolean => /^\/mobile\/v\/[^/]+\/s\/[^/]+/.test(path);

/**
 * 员工移动端 shell (design EmployeeMobileApp): polls /api/state, keeps the sheets (each with a history entry, so the
 * back gesture closes it first), toasts with 撤销 / 查看, deletes that wait for 撤销, completion toasts, the tab bar
 * and its own light / dark theme (kept on this device).
 */
export function MobileShell({ children }: { children: React.ReactNode }) {
  const { state, error, load } = useAppState();
  const router = useRouter();
  const path = usePathname();
  const player = useAudio();
  const stateRef = useRef<AppState | null>(state);
  stateRef.current = state ?? stateRef.current;
  const refresh = useCallback(async () => {
    const s = await load();
    if (s) stateRef.current = s;
    return s;
  }, [load]);

  const [dark, setDarkState] = useState(false);
  useEffect(() => {
    try { setDarkState(localStorage.getItem(THEME_KEY) === "1"); } catch { /* storage unavailable */ }
  }, []);
  const setDark = useCallback((d: boolean) => {
    setDarkState(d);
    try { localStorage.setItem(THEME_KEY, d ? "1" : "0"); } catch { /* storage unavailable */ }
  }, []);

  const [toastV, setToastV] = useState<{ text: string; act?: ToastAct } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((text: string, act?: ToastAct) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastV({ text, act });
    toastTimer.current = setTimeout(() => setToastV(null), act ? 4500 : 2400);
  }, []);
  const run = useCallback(async <T,>(p: Promise<T>, ok?: string): Promise<T | undefined> => {
    try {
      const out = await p;
      if (ok) toast(ok);
      await refresh();
      return out;
    } catch (e) {
      toast((e as Error).message);
      await refresh();
      return undefined;
    }
  }, [refresh, toast]);

  const [arm, setArm] = useState<string | null>(null);
  const armRef = useRef<string | null>(null);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armOr = useCallback((key: string, fn: () => void) => {
    if (armTimer.current) clearTimeout(armTimer.current);
    if (armRef.current === key) {
      armRef.current = null;
      setArm(null);
      fn();
      return;
    }
    armRef.current = key;
    setArm(key);
    armTimer.current = setTimeout(() => { armRef.current = null; setArm(null); }, 3000);
  }, []);

  // Sheets: opening one pushes a history entry, so the back gesture pops it and closes the sheet. Closing from the UI
  // goes back too; anything opened or visited before that pop lands is held until it does.
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const pushed = useRef(false);
  const popping = useRef(false);
  const queued = useRef<{ sheet?: Sheet; href?: string } | null>(null);
  const guard = useRef<(() => boolean) | null>(null);
  const openSheet = useCallback((s: Sheet) => {
    if (popping.current) return void (queued.current = { sheet: s });
    setSheet(s);
    if (!pushed.current) {
      window.history.pushState(null, "", window.location.href);
      pushed.current = true;
    }
  }, []);
  const closeSheet = useCallback(() => {
    if (guard.current?.()) return;
    guard.current = null;
    setSheet(null);
    if (pushed.current) {
      pushed.current = false;
      popping.current = true;
      window.history.back();
    }
  }, []);
  const go = useCallback((href: string) => {
    if (popping.current) return void (queued.current = { href });
    guard.current = null;
    setSheet(null);
    if (pushed.current) {
      pushed.current = false;
      router.replace(href); // over the sheet's entry: back returns to this page
    } else router.push(href);
  }, [router]);
  useEffect(() => {
    const onPop = () => {
      if (popping.current) {
        popping.current = false;
        const q = queued.current;
        queued.current = null;
        if (q?.sheet) openSheet(q.sheet);
        else if (q?.href) router.push(q.href);
        return;
      }
      if (!pushed.current) return; // a page navigation
      if (guard.current?.()) {
        window.history.pushState(null, "", window.location.href);
        return;
      }
      pushed.current = false;
      guard.current = null;
      setSheet(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [openSheet, router]);
  const setGuard = useCallback((g: (() => boolean) | null) => { guard.current = g; }, []);

  // 撤销 (closure 06): the item disappears now; the DELETE goes when the toast ends, or at once if the page goes away.
  const pending = useRef(new Map<string, { url: string; timer: ReturnType<typeof setTimeout> }>());
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const hide = useCallback((id: string, on: boolean) => setHidden((h) => {
    const n = new Set(h);
    if (on) n.add(id);
    else n.delete(id);
    return n;
  }), []);
  const deferDelete = useCallback(({ id, url, text }: { id: string; url: string; text: string }) => {
    hide(id, true);
    const timer = setTimeout(async () => {
      if (!pending.current.delete(id)) return;
      try { await api.del(url); } catch (e) { toast((e as Error).message); }
      await refresh();
      hide(id, false);
    }, 4500);
    pending.current.set(id, { url, timer });
    toast(text, { label: "撤销", fn: () => { clearTimeout(timer); pending.current.delete(id); hide(id, false); } });
  }, [hide, refresh, toast]);
  useEffect(() => {
    const flush = () => {
      for (const [id, p] of pending.current) {
        clearTimeout(p.timer);
        void fetch(p.url, { method: "DELETE", keepalive: true });
        pending.current.delete(id);
      }
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  // 任务与通知 (closure 09): my jobs and exports that ended since the last poll.
  const seen = useRef<Set<string> | null>(null);
  const exportsSeen = useRef<Map<string, string> | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  useEffect(() => {
    if (!state?.me) return;
    if (!seen.current) seen.current = new Set(state.history.map((h) => h.id));
    else {
      for (const n of newNotices(seen.current, state, state.me.id)) {
        const href = n.to && targetHref(n.to);
        toast(n.text, href && pathRef.current !== href.split("?")[0] ? { label: "查看", fn: () => go(href) } : undefined);
      }
      for (const h of state.history) seen.current.add(h.id);
    }
    const prev = exportsSeen.current;
    exportsSeen.current = new Map(state.exports.map((e) => [e.id, e.status]));
    for (const e of prev ? state.exports : []) {
      if (prev!.get(e.id) !== "running" || e.status === "running") continue;
      const name = state.videos.find((v) => v.id === e.videoId)?.name ?? "视频";
      if (e.status === "done" && e.file) toast(`「${name}」导出完成`, { label: "下载", fn: () => { window.location.href = downloadUrl(e.file!, `${name}.mp4`); } });
      else toast(`「${name}」导出失败`);
    }
  }, [state, toast, go]);

  const [returnTo, setReturnTo] = useState<ReturnTo | null>(null);
  const [rwBusy, setRwBusy] = useState<string | null>(null);
  const quota = useMemo(() => (state?.me ? videoQuota(state.me, state.usage.videoSec, state.jobs) : { quota: 0, used: 0, reserved: 0, remaining: 0 }), [state]);
  const m: M | null = state && {
    state, latest: () => stateRef.current ?? state, refresh, run, toast, sheet, openSheet, closeSheet, setGuard, go, hidden, deferDelete,
    arm, armOr, dark, setDark, returnTo, setReturnTo, quota, player, rwBusy, setRwBusy,
  };
  const seg = isSegPath(path);
  const badge = state ? state.jobs.length + state.exports.filter((e) => e.status === "running").length : 0;
  return (
    <div data-mtheme={dark ? "dark" : "light"} className="m-root">
      <div style={{ flex: "none", height: "env(safe-area-inset-top)" }} />
      {!m ? (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, color: "var(--color-neutral-600)" }}>
          <Spin size={24} /><span>{error ?? "正在连接…"}</span>
        </div>
      ) : (
        <Ctx.Provider value={m}>
          {children}
          {!seg && (
            <nav style={{ flex: "none", display: "flex", borderTop: "1px solid var(--color-divider)", background: "var(--color-surface)", paddingBottom: "max(env(safe-area-inset-bottom), 8px)" }}>
              {TABS.map((t, i) => (
                <button key={t.href} onClick={() => go(t.href)} style={{ position: "relative", flex: 1, height: 54, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, border: 0, background: "none", font: "inherit", fontSize: 11, fontWeight: 700, color: tabOf(path) === i ? "var(--color-accent-700)" : "var(--color-neutral-600)", cursor: "pointer" }}>
                  <MIcon name={t.icon} size={24} /><span>{t.label}</span>
                  {i === 2 && badge > 0 && (
                    <span style={{ position: "absolute", top: 4, left: "calc(50% + 6px)", minWidth: 18, height: 18, padding: "0 5px", boxSizing: "border-box", borderRadius: 9, background: "var(--color-accent)", color: "#fff", fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{badge}</span>
                  )}
                </button>
              ))}
            </nav>
          )}
          {sheet && <SheetHost />}
        </Ctx.Provider>
      )}
      {toastV && (
        <div style={{ position: "absolute", left: 12, right: 12, bottom: `calc(${seg ? 96 : 80}px + env(safe-area-inset-bottom))`, zIndex: 120, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
          <div role="status" style={{ maxWidth: "100%", display: "flex", alignItems: "center", gap: 6, minHeight: 44, boxSizing: "border-box", padding: `4px ${toastV.act ? 5 : 16}px 4px 16px`, borderRadius: 22, background: "color-mix(in srgb,var(--color-neutral-900) 92%,transparent)", color: "var(--color-bg)", boxShadow: "var(--shadow-md)", pointerEvents: "auto" }}>
            <span style={{ flex: 1, minWidth: 0, padding: "6px 0", fontSize: 13, fontWeight: 700, lineHeight: 1.4 }}>{toastV.text}</span>
            {toastV.act && (
              <button onClick={() => { const a = toastV.act!; if (toastTimer.current) clearTimeout(toastTimer.current); setToastV(null); a.fn(); }}
                style={{ flex: "none", height: 36, padding: "0 14px", borderRadius: 18, border: 0, background: "color-mix(in srgb,var(--color-bg) 16%,transparent)", color: "var(--color-accent-300)", font: "inherit", fontSize: 13, fontWeight: 800, cursor: "pointer" }}>{toastV.act.label}</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 5: `src/components/mobile/ui.tsx`**

```tsx
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Resource } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { MIcon } from "./MIcon";
import type { SegKind } from "./mvm";

export const DANGER = "var(--color-danger,#b4443c)";
/** Tile colours per material type (design TYPES). */
export const TYPE_VIS = {
  image: { bg: "repeating-linear-gradient(135deg,var(--color-accent-200) 0 6px,var(--color-accent-100) 6px 12px)", fg: "var(--color-accent-700)", label: "图片" },
  video: { bg: "var(--color-accent-800)", fg: "var(--color-accent-200)", label: "视频" },
  audio: { bg: "var(--color-neutral-200)", fg: "var(--color-neutral-700)", label: "音频" },
  voice: { bg: "var(--color-accent-100)", fg: "var(--color-accent-800)", label: "音色" },
} as const;
/** Chip, thumbnail and strip colours per segment state (design stView, stripBg). */
export const SEG_VIS: Record<SegKind, { chipBg: string; chipFg: string; thBg: string; thFg: string; icon: string; strip: string }> = {
  done: { chipBg: "var(--color-accent-100)", chipFg: "var(--color-accent-800)", thBg: "var(--color-accent-800)", thFg: "var(--color-accent-200)", icon: "play", strip: "var(--color-accent-600)" },
  running: { chipBg: "var(--color-accent)", chipFg: "#fff", thBg: "#1c2b3a", thFg: "#b9cde0", icon: "film", strip: "var(--color-accent-200)" },
  queued: { chipBg: "var(--color-neutral-200)", chipFg: "var(--color-neutral-800)", thBg: "#1c2b3a", thFg: "#b9cde0", icon: "loader", strip: "var(--color-neutral-300)" },
  draft: { chipBg: "var(--color-neutral-200)", chipFg: "var(--color-neutral-700)", thBg: "repeating-linear-gradient(135deg,var(--color-neutral-200) 0 6px,var(--color-neutral-100) 6px 12px)", thFg: "var(--color-neutral-500)", icon: "film", strip: "var(--color-neutral-200)" },
  failed: { chipBg: `color-mix(in srgb,${DANGER} 13%,transparent)`, chipFg: DANGER, thBg: "var(--color-neutral-200)", thFg: DANGER, icon: "x", strip: `color-mix(in srgb,${DANGER} 30%,transparent)` },
};
export const chipStyle = (bg: string, fg: string): React.CSSProperties => ({ alignSelf: "flex-start", fontSize: 11, fontWeight: 700, padding: "2px 7px", borderRadius: 5, background: bg, color: fg, whiteSpace: "nowrap" });

/** A tab's big title (视频 / 资源包 / 任务 / 我的), a line under it and an action on the right. */
export function PageTitle({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div style={{ flex: "none", display: "flex", alignItems: "flex-end", gap: 12, padding: "8px 16px 12px" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 style={{ margin: 0, fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 30, lineHeight: 1.15, letterSpacing: 0, textTransform: "none" }}>{title}</h1>
        {sub && <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--color-neutral-600)" }}>{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/** A sub-page's bar: ‹ back, an optional centred title, actions on the right. */
export function TopBar({ back, onBack, title, right }: { back: string; onBack: () => void; title?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 2, height: 52, padding: "0 4px", borderBottom: "1px solid var(--color-divider)" }}>
      <button onClick={onBack} className="m-link" style={{ flex: "none", display: "flex", alignItems: "center", height: 44, maxWidth: title ? 96 : 200, padding: "0 6px 0 4px", fontSize: 16, overflow: "hidden" }}>
        <MIcon name="back" size={26} /><span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{back}</span>
      </button>
      {title ? <div style={{ flex: 1, minWidth: 0, textAlign: "center", fontWeight: 800, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div> : <span style={{ flex: 1 }} />}
      {right}
    </div>
  );
}

export function Empty({ text, dashed }: { text: string; dashed?: boolean }) {
  return <div style={{ padding: dashed ? 22 : "24px 0", borderRadius: 12, border: dashed ? "1.5px dashed var(--color-neutral-300)" : 0, textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>{text}</div>;
}

/** A page whose video, segment or pack is gone (deleted elsewhere, or a stale link). */
export function Missing({ back, onBack, text }: { back: string; onBack: () => void; text: string }) {
  return (
    <>
      <TopBar back={back} onBack={onBack} />
      <div className="m-scroll" style={{ padding: 16 }}><Empty text={text} /></div>
    </>
  );
}

export function Switch({ on, onClick, disabled, label }: { on: boolean; onClick: () => void; disabled?: boolean; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={onClick} disabled={disabled}
      style={{ flex: "none", width: 51, height: 31, borderRadius: 16, border: 0, padding: 2, background: on ? "var(--color-accent)" : "var(--color-neutral-300)", display: "flex", justifyContent: on ? "flex-end" : "flex-start", cursor: "pointer", transition: "background .15s" }}>
      <span style={{ width: 27, height: 27, borderRadius: "50%", background: "#fff", boxShadow: "0 2px 4px rgba(0,0,0,.2)" }} />
    </button>
  );
}

/** The design's segmented control (.seg): one option pressed. `dot` marks the option generation uses. */
export function MSeg<T extends string | number>({ value, options, onChange, small, style }: { value: T; options: { value: T; label: React.ReactNode; dot?: boolean }[]; onChange: (v: T) => void; small?: boolean; style?: React.CSSProperties }) {
  return (
    <div className="m-seg" style={{ padding: small ? 2 : 3, ...style }}>
      {options.map((o) => (
        <button key={String(o.value)} aria-pressed={o.value === value} onClick={() => onChange(o.value)} style={small ? { padding: "4px 10px", fontSize: 13 } : undefined}>
          {o.label}
          {o.dot && <span title="生成使用此提示词" style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-accent)" }} />}
        </button>
      ))}
    </div>
  );
}

/** A sheet's head: title, a line under it, and ✕ or 完成. */
export function SheetHead({ title, sub, onClose, done }: { title: React.ReactNode; sub?: React.ReactNode; onClose: () => void; done?: boolean }) {
  return (
    <div style={{ flex: "none", display: "flex", alignItems: "flex-start", gap: 10, padding: "4px 8px 10px 16px" }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2, paddingTop: 4 }}>
        <span style={{ fontWeight: 800, fontSize: 19 }}>{title}</span>
        {sub && <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--color-neutral-600)" }}>{sub}</span>}
      </div>
      {done
        ? <button onClick={onClose} className="m-link" style={{ height: 44, padding: "0 12px", fontSize: 16, fontWeight: 800 }}>完成</button>
        : <button onClick={onClose} aria-label="关闭" style={{ width: 44, height: 44, border: 0, background: "none", color: "var(--color-neutral-700)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="x" size={22} /></button>}
    </div>
  );
}

/** A material's tile: its thumbnail when it has one, else the type's pattern and icon (`icon` 0: none, e.g. under a play button). */
export function ResThumb({ r, icon = 24, style, children }: { r: Pick<Resource, "type" | "thumb">; icon?: number; style?: React.CSSProperties; children?: React.ReactNode }) {
  const t = TYPE_VIS[r.type];
  const src = fileUrl(r.thumb);
  return (
    <div style={{ position: "relative", background: t.bg, color: t.fg, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", ...style }}>
      {src ? <img src={src} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /> : icon ? <MIcon name={r.type} size={icon} /> : null}
      {children}
    </div>
  );
}

export function Badge({ text }: { text: string }) {
  return <span style={{ position: "absolute", right: 4, bottom: 4, fontSize: 10, fontWeight: 700, padding: "0 5px", borderRadius: 4, background: "color-mix(in srgb,var(--color-neutral-900) 70%,transparent)", color: "var(--color-bg)" }}>{text}</span>;
}

/**
 * A field edited against a polled value: while focused or saving it keeps what is typed (the 1 s / 5 s poll must not
 * overwrite it); saves `delay` ms after typing stops (or only on blur when null), on blur, and when the page goes.
 * `settled()` resolves when the latest save has landed (生成 waits for the prompt).
 */
export function useDraft(incoming: string, save: (v: string) => Promise<unknown>, delay: number | null = 800) {
  const [draft, setDraft] = useState(incoming);
  const [focused, setFocused] = useState(false);
  const [saved, setSaved] = useState(0);
  const pending = useRef<string | null>(null);
  const inflight = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });
  useEffect(() => { if (!focused && pending.current === null) setDraft(incoming); }, [incoming, focused, saved]);
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    const v = pending.current;
    if (v === null) return inflight.current;
    inflight.current = saveRef.current(v).catch(() => undefined).finally(() => {
      if (pending.current === v) pending.current = null;
      setSaved((n) => n + 1);
    });
    return inflight.current;
  }, []);
  useEffect(() => () => void flush(), [flush]);
  return {
    value: draft,
    set: (v: string) => {
      setDraft(v);
      pending.current = v;
      if (timer.current) clearTimeout(timer.current);
      if (delay !== null) timer.current = setTimeout(() => void flush(), delay);
    },
    onFocus: () => setFocused(true),
    onBlur: () => { setFocused(false); void flush(); },
    settled: () => flush(),
  };
}
```

- [ ] **Step 6: `src/components/mobile/sheets/SheetHost.tsx`**

```tsx
"use client";
import { useM } from "../shell";

/** The bottom sheet frame (design sheetOn): dimmed backdrop, grabber, at most 90 % high; tapping outside closes it. */
export function SheetHost() {
  const { sheet, closeSheet } = useM();
  if (!sheet) return null;
  return (
    <div onClick={closeSheet} style={{ position: "absolute", inset: 0, zIndex: 80, background: "color-mix(in srgb,#0b1118 42%,transparent)", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div role="dialog" onClick={(e) => e.stopPropagation()} style={{ maxHeight: "90%", display: "flex", flexDirection: "column", background: "var(--color-bg)", borderRadius: "18px 18px 0 0", boxShadow: "var(--shadow-lg)", paddingBottom: "max(env(safe-area-inset-bottom), 8px)", overflow: "hidden" }}>
        <div style={{ flex: "none", display: "flex", justifyContent: "center", padding: "8px 0 4px" }}><span style={{ width: 38, height: 5, borderRadius: 3, background: "var(--color-neutral-300)" }} /></div>
        {/* sheets */}
      </div>
    </div>
  );
}
```

- [ ] **Step 7: Typecheck and build**

Run: `pnpm typecheck`
Expected: no errors.
Run: `pnpm build 2>&1 | tail -30`
Expected: the build succeeds. The route list shows `/mobile`, `/mobile/v/[id]`, `/mobile/v/[id]/s/[seg]`, `/mobile/packs`, `/mobile/packs/[id]`, `/mobile/tasks`, `/mobile/me` and `/api/mobile/manifest`.

- [ ] **Step 8: Commit**

```bash
git add src/components/useAppState.ts src/app/mobile src/app/api/mobile src/components/mobile/MIcon.tsx src/components/mobile/shell.tsx src/components/mobile/ui.tsx src/components/mobile/sheets/SheetHost.tsx
git commit -m "feat(mobile): /mobile shell — palette, icons, sheets with back gesture, 撤销, toasts, tabs

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 10: 视频 list, 视频详情, and the video sheets (操作 / 关联资源包 / 导出拼接)

**Files:**
- Create: `src/components/mobile/VideosScreen.tsx`, `src/components/mobile/VideoScreen.tsx`, `src/components/mobile/sheets/VideoSheets.tsx`
- Modify: `src/app/mobile/page.tsx`, `src/app/mobile/v/[id]/page.tsx`, `src/components/mobile/sheets/SheetHost.tsx`

**Interfaces:**
- Consumes: `useM`, the `Sheet` kinds `videoMore` / `link` / `export` (Task 9); `videoCard`, `segView`, `videoSegs`, `exportRows` (Task 8); `ui.tsx` parts.
- Produces: `ActionList({ title, sub, items })` from `sheets/VideoSheets.tsx`. Task 11's 片段操作 reuses it.
- Ruling, export: there is no transition picker on the phone, so the export is always `transition: "none"`. The sheet says that 淡入淡出 / 闪白 are on the desktop. The design's line 「沿用电脑端的上次导出配置」 cannot be honoured, because the desktop does not store a last choice.

- [ ] **Step 1: `src/components/mobile/VideosScreen.tsx`**

```tsx
"use client";
import type { Video } from "@/lib/types";
import { api } from "../api";
import { MIcon, Spin } from "./MIcon";
import { videoCard } from "./mvm";
import { useM } from "./shell";
import { Empty, PageTitle, SEG_VIS } from "./ui";

/** 视频 (design 视频列表): a card per video — its segments' states as a strip, totals, linked packs, what is generating. */
export function VideosScreen() {
  const m = useM();
  const { state } = m;
  const videos = state.videos.filter((v) => !m.hidden.has(v.id)).sort((a, b) => b.createdAt - a.createdAt);
  const segs = state.segments.filter((s) => !m.hidden.has(s.id));
  const newVideo = async () => {
    const out = await m.run(api.post<{ video: Video }>("/api/videos"));
    if (out) m.go(`/mobile/v/${out.video.id}`);
  };
  return (
    <>
      <PageTitle title="视频" sub={`${state.me?.name ?? ""} · 本月视频剩余 ${m.quota.remaining} 秒`}
        right={<button className="btn btn-primary" onClick={() => void newVideo()} aria-label="新建视频" style={{ width: 44, height: 44, padding: 0, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center" }}><MIcon name="plus" size={20} /></button>} />
      <div className="m-scroll" style={{ padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        {videos.map((v) => {
          const c = videoCard(v, segs, state.jobs, state.packs);
          return (
            <button key={v.id} className="m-card" onClick={() => m.go(`/mobile/v/${v.id}`)} style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14 }}>
              {c.total ? (
                <div style={{ display: "flex", gap: 3, height: 40 }}>
                  {c.strip.map((x, i) => (
                    <span key={i} style={{ flex: 1, borderRadius: 4, background: SEG_VIS[x.k].strip, position: "relative", overflow: "hidden" }}>
                      <span style={{ position: "absolute", left: 0, bottom: 0, height: 3, width: `${x.progress}%`, background: "var(--color-accent)" }} />
                    </span>
                  ))}
                </div>
              ) : <div style={{ height: 40, borderRadius: 6, border: "1.5px dashed var(--color-neutral-300)" }} />}
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.name}</span>
                <span style={{ color: "var(--color-neutral-500)" }}><MIcon name="fwd" size={18} /></span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 13, color: "var(--color-neutral-600)" }}>
                <span>{c.summary}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}><MIcon name="pkg" size={12} /><span style={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.packs}</span></span>
              </div>
              {c.generating > 0 && (
                <span style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 6, padding: "3px 9px", borderRadius: 6, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, fontWeight: 700 }}><Spin size={13} />{c.generating} 个片段生成中</span>
              )}
            </button>
          );
        })}
        {!videos.length && <Empty text="还没有视频，点右上角「+」新建" dashed />}
      </div>
    </>
  );
}
```

- [ ] **Step 2: `src/components/mobile/VideoScreen.tsx`**

```tsx
"use client";
import { useParams } from "next/navigation";
import { clock } from "@/lib/dims";
import { MODE_LABEL } from "@/lib/labels";
import type { Segment } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../api";
import { outputLabel, segIndex } from "../vm";
import { MIcon } from "./MIcon";
import { segView, videoCard, videoSegs } from "./mvm";
import { useM } from "./shell";
import { chipStyle, Empty, Missing, SEG_VIS, TopBar, useDraft } from "./ui";

/** 视频详情 (design isVideo): name, output (read-only), linked packs, progress, the segment cards and 新片段. */
export function VideoScreen() {
  const { id } = useParams<{ id: string }>();
  const m = useM();
  const { state } = m;
  const video = m.hidden.has(id) ? undefined : state.videos.find((v) => v.id === id);
  // Closure 10: a name cleared to nothing comes back as 未命名视频.
  const name = useDraft(video?.name ?? "", (v) => m.run(api.patch(`/api/videos/${id}`, { name: v.trim() || "未命名视频" })), null);
  if (!video) return <Missing back="视频" onBack={() => m.go("/mobile")} text="视频不存在或已删除" />;
  const segs = videoSegs(state.segments, video.id).filter((s) => !m.hidden.has(s.id));
  const card = videoCard(video, segs, state.jobs, state.packs);
  const linked = video.packIds.map((p) => state.packs.find((x) => x.id === p)?.name).filter(Boolean);
  const addSeg = async () => {
    const out = await m.run(api.post<{ segment: Segment }>(`/api/videos/${video.id}/segments`));
    if (out) m.go(`/mobile/v/${video.id}/s/${out.segment.id}`);
  };
  return (
    <>
      <TopBar back="视频" onBack={() => m.go("/mobile")} right={<>
        <button className="m-link" onClick={() => m.openSheet({ k: "export", videoId: video.id })} style={{ display: "flex", alignItems: "center", gap: 6, height: 44, padding: "0 8px", fontSize: 15, fontWeight: 700 }}><MIcon name="download" size={18} />导出</button>
        <button className="m-link" onClick={() => m.openSheet({ k: "videoMore", videoId: video.id })} aria-label="视频操作" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}><MIcon name="more" size={22} w={2.2} /></button>
      </>} />
      <div className="m-scroll" style={{ padding: "14px 16px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input className="m-field" aria-label="视频名称" placeholder="视频名称" value={name.value} onChange={(e) => name.set(e.target.value)} onFocus={name.onFocus} onBlur={name.onBlur}
            style={{ width: "100%", marginLeft: -8, padding: "2px 8px", fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 24, lineHeight: 1.25, background: "transparent", borderColor: "transparent", borderRadius: 8 }} />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span style={{ display: "flex", alignItems: "center", height: 28, padding: "0 10px", borderRadius: 7, background: "var(--color-neutral-200)", fontSize: 12, fontWeight: 600, color: "var(--color-neutral-800)" }}>{video.ratio} · {video.res} · {outputLabel(video)}</span>
            <button onClick={() => m.openSheet({ k: "link", videoId: video.id })} title="管理关联资源包"
              style={{ display: "flex", alignItems: "center", gap: 5, height: 28, padding: "0 10px", borderRadius: 7, border: 0, background: "var(--color-accent-100)", font: "inherit", fontSize: 12, fontWeight: 700, color: "var(--color-accent-800)", maxWidth: "100%", minWidth: 0, overflow: "hidden", cursor: "pointer" }}>
              <MIcon name="pkg" size={12} /><span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{linked.length ? `资源包 ${linked.length} · ${linked.join("、")}` : "关联资源包"}</span>
            </button>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--color-neutral-700)" }}>
            <span style={{ flex: 1 }}>{card.total} 个片段 · 总时长 {clock(card.totalSec)}</span>
            <span style={{ fontWeight: 700, color: "var(--color-accent-700)" }}>完成 {card.done}/{card.total}</span>
          </div>
          <div style={{ display: "flex", gap: 2, height: 4, borderRadius: 2, overflow: "hidden" }}>
            {card.strip.map((x, i) => <span key={i} style={{ flex: x.sec, background: SEG_VIS[x.k].strip }} />)}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {segs.map((s, i) => {
            const v = segView(s, video, i, state.jobs);
            const vis = SEG_VIS[v.k];
            const thumb = fileUrl(s.thumb);
            const voices = s.mode === "ref" ? Object.keys(s.refVoice).length : 0;
            return (
              <button key={s.id} className="m-card" onClick={() => m.go(`/mobile/v/${video.id}/s/${s.id}`)} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 76, padding: 10, borderRadius: 12 }}>
                <div style={{ position: "relative", flex: "none", width: 100, aspectRatio: "16/9", borderRadius: 7, background: vis.thBg, color: vis.thFg, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                  {thumb ? <img src={thumb} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /> : <MIcon name={vis.icon} size={18} />}
                  <span style={{ position: "absolute", right: 4, bottom: 4, fontSize: 10, fontWeight: 700, padding: "0 4px", borderRadius: 3, background: "color-mix(in srgb,var(--color-neutral-900) 70%,transparent)", color: "var(--color-bg)" }}>{s.durationSec}s</span>
                  {v.k === "running" && <span style={{ position: "absolute", left: 0, bottom: 0, height: 3, width: `${v.progress}%`, background: "var(--color-accent)" }} />}
                </div>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "baseline", minWidth: 0 }}>
                    <span style={{ fontWeight: 800, fontSize: 14, color: "var(--color-accent-700)" }}>{segIndex(i)}</span>
                    <span style={{ fontSize: 15, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--color-neutral-600)", whiteSpace: "nowrap" }}>
                    <MIcon name={s.mode} size={13} /><span>{MODE_LABEL[s.mode]}</span>
                    {voices > 0 && <span style={{ display: "flex", alignItems: "center", gap: 3 }}>· <MIcon name="mic" size={12} />{voices} 个音色</span>}
                  </div>
                  <span style={chipStyle(vis.chipBg, vis.chipFg)}>{v.label}</span>
                </div>
                <span style={{ color: "var(--color-neutral-500)" }}><MIcon name="fwd" size={18} /></span>
              </button>
            );
          })}
          {!segs.length && <Empty text="还没有片段" />}
          <button onClick={() => void addSeg()} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 52, borderRadius: 12, border: "1.5px dashed var(--color-neutral-400)", background: "none", font: "inherit", fontSize: 15, fontWeight: 700, color: "var(--color-accent-700)", cursor: "pointer" }}><MIcon name="plus" size={16} />新片段</button>
        </div>
      </div>
    </>
  );
}
```

- [ ] **Step 3: `src/components/mobile/sheets/VideoSheets.tsx`**

```tsx
"use client";
import { clock } from "@/lib/dims";
import type { ExportRun } from "@/lib/types";
import { api } from "../../api";
import { MIcon } from "../MIcon";
import { exportRows, segView, videoSegs } from "../mvm";
import { useM } from "../shell";
import { DANGER, SheetHead } from "../ui";

/** An action list (design mo): title, a line, and rows; a disabled row is dimmed. */
export function ActionList({ title, sub, items }: { title: string; sub: string; items: { label: string; icon: string; on: () => void; danger?: boolean; disabled?: boolean }[] }) {
  return (
    <>
      <div style={{ flex: "none", padding: "4px 16px 10px", display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontWeight: 800, fontSize: 17 }}>{title}</span>
        <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{sub}</span>
      </div>
      <div style={{ flex: "none", margin: "0 16px 8px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)", overflow: "hidden" }}>
        {items.map((a, i) => (
          <button key={a.icon} onClick={a.on} disabled={a.disabled}
            style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 54, padding: "0 16px", border: 0, borderTop: i ? "1px solid var(--color-divider)" : 0, background: "none", font: "inherit", fontSize: 16, color: a.danger ? DANGER : "var(--color-text)", textAlign: "left", cursor: "pointer", opacity: a.disabled ? 0.4 : 1 }}>
            <MIcon name={a.icon} size={20} />{a.label}
          </button>
        ))}
      </div>
    </>
  );
}

/** 视频操作 (design vmore): 导出拼接, 关联资源包, 删除视频 (two taps; 撤销 for 4.5 s, closure 10). */
export function VideoMoreSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const video = m.state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const segs = videoSegs(m.state.segments, videoId);
  const running = segs.filter((s, i) => ["running", "queued"].includes(segView(s, video, i, m.state.jobs).k)).length;
  const del = () => m.armOr("delvid", () => {
    m.deferDelete({ id: videoId, url: `/api/videos/${videoId}`, text: `已删除「${video.name}」${running ? ` · ${running} 个生成将终止` : ""}` });
    m.go("/mobile");
  });
  return (
    <ActionList title={video.name} sub={`${segs.length} 个片段`} items={[
      { label: "导出拼接", icon: "download", on: () => m.openSheet({ k: "export", videoId }) },
      { label: "关联资源包", icon: "pkg", on: () => m.openSheet({ k: "link", videoId }) },
      { label: m.arm === "delvid" ? (running ? `${running} 个片段生成中 · 再点一次全部终止并删除` : "再点一次确认删除") : "删除视频", icon: "trash", danger: true, on: del },
    ]} />
  );
}

/** 关联资源包 (design lk): linked packs come first in the material picker; any pack's materials can still be used. */
export function LinkSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const video = m.state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const toggle = (packId: string) => void m.run(api.patch(`/api/videos/${videoId}`, { packIds: video.packIds.includes(packId) ? video.packIds.filter((x) => x !== packId) : [...video.packIds, packId] }));
  return (
    <>
      <SheetHead title="关联资源包" sub="关联的资源包排在素材面板前面；未关联的素材也能直接引用" onClose={m.closeSheet} done />
      <div className="m-scroll" style={{ margin: "0 16px 8px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)" }}>
        {m.state.packs.map((p, i) => {
          const on = video.packIds.includes(p.id);
          const n = m.state.resources.filter((r) => r.packId === p.id).length;
          return (
            <button key={p.id} role="checkbox" aria-checked={on} onClick={() => toggle(p.id)} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 60, padding: "8px 14px", border: 0, borderTop: i ? "1px solid var(--color-divider)" : 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
              <span style={{ flex: "none", width: 24, height: 24, boxSizing: "border-box", borderRadius: 7, border: `1.5px solid ${on ? "var(--color-accent)" : "var(--color-neutral-400)"}`, background: on ? "var(--color-accent)" : "transparent", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>{on && <MIcon name="check" size={15} w={2.4} />}</span>
              <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>{p.name}</span>
                <span style={{ fontSize: 12, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{n} 个素材{p.description ? ` · ${p.description}` : ""}</span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** 导出拼接 (design ex): every finished take that still matches the video, in order; the rest are listed as skipped. */
export function ExportSheet({ videoId }: { videoId: string }) {
  const m = useM();
  const video = m.state.videos.find((v) => v.id === videoId);
  if (!video) return null;
  const x = exportRows(video, m.state.segments);
  const running = m.state.exports.some((e) => e.videoId === videoId && e.status === "running");
  const start = async () => {
    m.closeSheet();
    const out = await m.run(api.post<{ export: ExportRun }>(`/api/videos/${videoId}/export`, { segmentIds: x.chosen.map((s) => s.id), transition: "none" }));
    if (out) m.toast("导出已开始", { label: "查看", fn: () => m.go("/mobile/tasks") });
  };
  const box: React.CSSProperties = { display: "flex", gap: 6, padding: "9px 12px", borderRadius: 10, fontSize: 12, lineHeight: 1.5 };
  return (
    <>
      <SheetHead title="导出拼接" sub={`${video.ratio} · ${video.res} · 共 ${x.chosen.length} 个片段`} onClose={m.closeSheet} />
      <div style={{ flex: "none", margin: "0 16px 10px", display: "flex", gap: 2, height: 8, borderRadius: 4, overflow: "hidden", background: x.chosen.length ? "transparent" : "var(--color-neutral-200)" }}>
        {x.chosen.map((s) => <span key={s.id} style={{ flex: s.durationSec, background: "var(--color-accent)" }} />)}
      </div>
      <div className="m-scroll" style={{ margin: "0 16px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)" }}>
        {x.rows.map((r, i) => (
          <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 46, padding: "0 14px", borderTop: i ? "1px solid var(--color-divider)" : 0, opacity: r.ok ? 1 : 0.55 }}>
            <span style={{ flex: "none", display: "flex", color: r.warn ? DANGER : r.ok ? "var(--color-accent)" : "var(--color-neutral-500)" }}><MIcon name={r.warn ? "warn" : r.ok ? "check" : "x"} size={16} w={2} /></span>
            <span style={{ fontWeight: 800, fontSize: 13, color: "var(--color-accent-700)" }}>{r.idx}</span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
            <span style={{ flex: "none", fontSize: 12, color: "var(--color-neutral-600)" }}>{r.note}</span>
          </div>
        ))}
      </div>
      <div style={{ flex: "none", padding: "12px 16px 6px", display: "flex", flexDirection: "column", gap: 8 }}>
        {x.skippedStale > 0 && (
          <div style={{ ...box, background: `color-mix(in srgb,${DANGER} 9%,transparent)`, color: DANGER }}>
            <span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="warn" size={13} /></span>
            {x.skippedStale} 个片段在生成后改过设置（Motion 衔接或分辨率），旧成片不能拼接，重新生成后再导出。
          </div>
        )}
        {x.blocked && <div style={{ ...box, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)" }}>{x.blocked}</div>}
        <button className="btn btn-primary" onClick={() => void start()} disabled={!!x.blocked || running} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}>
          <MIcon name="download" size={18} />{running ? "正在导出…" : `开始导出 · ${clock(x.totalSec)}`}
        </button>
        <span style={{ fontSize: 12, textAlign: "center", color: "var(--color-neutral-600)" }}>不加转场；需要淡入淡出或闪白，请在电脑端导出</span>
      </div>
    </>
  );
}
```

- [ ] **Step 4: Pages and sheets**

`src/app/mobile/page.tsx`:
```tsx
import { VideosScreen } from "@/components/mobile/VideosScreen";

export default function Page() {
  return <VideosScreen />;
}
```
`src/app/mobile/v/[id]/page.tsx`:
```tsx
import { VideoScreen } from "@/components/mobile/VideoScreen";

export default function Page() {
  return <VideoScreen />;
}
```
`src/components/mobile/sheets/SheetHost.tsx`: add `import { ExportSheet, LinkSheet, VideoMoreSheet } from "./VideoSheets";` and, above `{/* sheets */}`:
```tsx
        {sheet.k === "videoMore" && <VideoMoreSheet videoId={sheet.videoId} />}
        {sheet.k === "link" && <LinkSheet videoId={sheet.videoId} />}
        {sheet.k === "export" && <ExportSheet videoId={sheet.videoId} />}
```

- [ ] **Step 5: Typecheck, the mvm tests, commit**

Run: `pnpm typecheck && pnpm vitest run src/components/mobile`
Expected: no type errors; the mvm tests pass.
```bash
git add src/components/mobile/VideosScreen.tsx src/components/mobile/VideoScreen.tsx src/components/mobile/sheets src/app/mobile/page.tsx "src/app/mobile/v/[id]/page.tsx"
git commit -m "feat(mobile): 视频 list and 视频详情 with 导出拼接, 关联资源包, 删除 (撤销)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: 片段编辑 — preview, mode, materials, prompt, settings, 生成 (with 改写稿过期 and 内存 questions)

**Files:**
- Create: `src/components/mobile/generate.ts`, `src/components/mobile/SegmentScreen.tsx`, `src/components/mobile/sheets/SegSheets.tsx`
- Modify: `src/app/mobile/v/[id]/s/[seg]/page.tsx`, `src/components/mobile/sheets/SheetHost.tsx`

**Interfaces:**
- Consumes:
  - from Task 8: `segView`, `segBlocker`, `genNote`, `segStale`, `staleText`, `voiceBindRows`, `voiceFull`, `videoSegs`, `videoShort`;
  - from Task 9: `useM` (incl. `rwBusy`, `latest`, `refresh`), `useDraft`;
  - from Task 10: `ActionList`;
  - existing: `insertToken`, `continuesTake`, `segmentJobs`, `segSubjects`, `segVoices`, `outputLabel`, `featureOn`, `resFloorIssue`.
- Produces: `useGenerate() → { generate(segId), checked(segId, orig?), submit(segId, orig?), rewrite(segId): Promise<Segment | null> }`. Tasks 12 and 14 use it (retry from 任务).
- Produces: the sheets `SegMoreSheet`, `StaleSheet`, `MemorySheet`. It also opens `pick`, `voice` and `preview` sheets (Tasks 12, 13) and `quota` (Task 14).
- Ruling, 改用原文生成: this generates once with the original prompt (`{prompt: "orig"}`), as the desktop does. The design instead switched 生成使用 to 原文. That changes the setting, and the user may only have meant this one run.
- Ruling, the 清晰增强 (sharpen) switch is not on the phone (spec §7). Generation keeps the segment's stored value.

- [ ] **Step 1: `src/components/mobile/generate.ts`**

```ts
"use client";
import type { MemoryRisk } from "@/lib/comfy/memory";
import { featureOn } from "@/lib/recipes";
import type { Segment } from "@/lib/types";
import { api } from "../api";
import { segStale } from "./mvm";
import { useM } from "./shell";

/**
 * 生成 on the phone, in the desktop's order: an outdated 改写稿 asks first (closure 02), then the memory check, then
 * the queue. A 409 for an outdated rewrite (the 原文 saved just before 生成) opens the same question.
 */
export function useGenerate() {
  const m = useM();
  const submit = async (segId: string, orig = false): Promise<boolean> => {
    try {
      await api.post(`/api/segments/${segId}/generate`, orig ? { prompt: "orig" } : {});
      const seg = ((await m.refresh()) ?? m.latest()).segments.find((x) => x.id === segId);
      m.toast(`已加入 ComfyUI 队列${seg ? ` · 预占 ${seg.durationSec} 秒` : ""}`);
      return true;
    } catch (e) {
      const msg = (e as Error).message;
      await m.refresh();
      if (msg.includes("改写稿已过期")) m.openSheet({ k: "stale", segId });
      else m.toast(msg);
      return false;
    }
  };
  // 内存风险: comparable segments took the machine near its RAM limit — the user decides (no answer: just go).
  const checked = async (segId: string, orig = false): Promise<boolean> => {
    const { risk } = await api.get<{ risk: MemoryRisk | null }>(`/api/segments/${segId}/memory-risk`).catch(() => ({ risk: null }));
    if (!risk) return submit(segId, orig);
    m.openSheet({ k: "memory", segId, risk, orig });
    return false;
  };
  const generate = async (segId: string): Promise<void> => {
    const s = (await m.refresh()) ?? m.latest();
    const seg = s.segments.find((x) => x.id === segId);
    if (!seg) return;
    if (featureOn(s.config, "rewrite") && seg.rewrite?.use === "rw" && segStale(seg, s).length) return m.openSheet({ k: "stale", segId });
    await checked(segId);
  };
  const rewrite = async (segId: string): Promise<Segment | null> => {
    const c = m.latest().config;
    const model = c.rwModel || c.models[0]?.name;
    if (!model) {
      m.toast("还没有可用的改写模型，请联系管理员");
      return null;
    }
    m.setRwBusy(segId);
    const out = await m.run(api.post<{ segment: Segment }>(`/api/segments/${segId}/rewrite`, { model }));
    m.setRwBusy(null);
    return out?.segment ?? null;
  };
  return { generate, checked, submit, rewrite };
}
```

- [ ] **Step 2: `src/components/mobile/sheets/SegSheets.tsx`**

```tsx
"use client";
import type { MemoryRisk } from "@/lib/comfy/memory";
import type { Segment } from "@/lib/types";
import { api } from "../../api";
import { segIndex } from "../../vm";
import { useGenerate } from "../generate";
import { MIcon } from "../MIcon";
import { segStale, staleText, videoSegs } from "../mvm";
import { useM } from "../shell";
import { ActionList } from "./VideoSheets";

/** 片段操作 (design mo): 上移 / 下移 / 复制片段 / 删除片段 (two taps; 撤销 for 4.5 s). */
export function SegMoreSheet({ segId }: { segId: string }) {
  const m = useM();
  const seg = m.state.segments.find((s) => s.id === segId);
  if (!seg) return null;
  const siblings = videoSegs(m.state.segments, seg.videoId);
  const i = siblings.findIndex((s) => s.id === segId);
  const generating = m.state.jobs.some((j) => j.kind === "segment" && j.targetId === segId);
  const move = async (by: -1 | 1) => {
    m.closeSheet();
    await m.run(api.post(`/api/segments/${segId}/move`, { by }), `已移到第 ${i + by + 1} 位`);
  };
  const duplicate = async () => {
    const out = await m.run(api.post<{ segment: Segment }>(`/api/segments/${segId}/duplicate`));
    if (!out) return;
    m.go(`/mobile/v/${seg.videoId}/s/${out.segment.id}`);
    m.toast(`已复制为 ${segIndex(i + 1)} · 素材、音色、提示词与参数已带上`);
  };
  const del = () => m.armOr("delseg", () => {
    m.deferDelete({ id: segId, url: `/api/segments/${segId}`, text: `已删除「${seg.name}」${generating ? " · 生成将终止" : ""}` });
    m.go(`/mobile/v/${seg.videoId}`);
  });
  return (
    <ActionList title={`${segIndex(i)} ${seg.name}`} sub="复制会带上素材、图片音色、提示词与参数" items={[
      { label: "上移", icon: "up", disabled: i === 0, on: () => void move(-1) },
      { label: "下移", icon: "down", disabled: i === siblings.length - 1, on: () => void move(1) },
      { label: "复制片段", icon: "copy", on: () => void duplicate() },
      { label: m.arm === "delseg" ? (generating ? "生成中 · 再点一次终止并删除" : "再点一次确认删除") : "删除片段", icon: "trash", danger: true, on: del },
    ]} />
  );
}

/** 改写稿已过期 (closure 02, design sg): rewrite then generate, generate once with the 原文, or keep the old rewrite. */
export function StaleSheet({ segId }: { segId: string }) {
  const m = useM();
  const gen = useGenerate();
  const seg = m.state.segments.find((s) => s.id === segId);
  if (!seg) return null;
  const reason = staleText(segStale(seg, m.state)) || "改写稿与当前设置不一致";
  const then = (fn: () => Promise<unknown>) => {
    m.closeSheet();
    void fn();
  };
  return (
    <>
      <div style={{ flex: "none", padding: "4px 16px 8px", display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ fontWeight: 800, fontSize: 19 }}>改写稿已过期</span>
        <span style={{ fontSize: 14, lineHeight: 1.55, color: "var(--color-neutral-700)" }}>{reason}。直接生成会用旧的改写稿，最新的修改不会生效。</span>
      </div>
      <div style={{ flex: "none", padding: "8px 16px 6px", display: "flex", flexDirection: "column", gap: 8 }}>
        <button className="btn btn-primary" onClick={() => then(async () => { if (await gen.rewrite(segId)) await gen.checked(segId); })} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}><MIcon name="sparkle" size={17} />重新改写后生成</button>
        <button className="btn btn-secondary" onClick={() => then(() => gen.checked(segId, true))} style={{ minHeight: 48, justifyContent: "center", fontSize: 15 }}>改用原文生成</button>
        <button onClick={() => then(async () => { if (await m.run(api.patch(`/api/segments/${segId}`, { rewriteCurrent: true }))) await gen.checked(segId); })}
          style={{ minHeight: 44, border: 0, background: "none", font: "inherit", fontSize: 14, color: "var(--color-neutral-700)", cursor: "pointer" }}>仍用旧改写稿生成</button>
      </div>
    </>
  );
}

const gb = (b: number) => Math.round(b / 2 ** 30);
/** 内存可能不够 (as the desktop's MemoryRiskDialog): go anyway or not. */
export function MemorySheet({ segId, risk, orig }: { segId: string; risk: MemoryRisk; orig: boolean }) {
  const m = useM();
  const gen = useGenerate();
  return (
    <>
      <div style={{ flex: "none", padding: "4px 16px 8px", display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ fontWeight: 800, fontSize: 19 }}>内存可能不够</span>
        <span style={{ fontSize: 14, lineHeight: 1.55, color: "var(--color-neutral-700)" }}>
          最近 {risk.jobs} 个规模相近的片段运行时，整机内存用到约 {gb(risk.peakUsed)} / {gb(risk.total)} GB。继续生成可能因内存不足失败（ComfyUI 会自动重启）。缩短时长可以减少内存占用。
        </span>
      </div>
      <div style={{ flex: "none", padding: "8px 16px 6px", display: "flex", flexDirection: "column", gap: 8 }}>
        <button className="btn btn-primary" onClick={() => { m.closeSheet(); void gen.submit(segId, orig); }} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}><MIcon name="sparkle" size={17} />仍要生成</button>
        <button className="btn btn-secondary" onClick={m.closeSheet} style={{ minHeight: 48, justifyContent: "center", fontSize: 15 }}>取消</button>
      </div>
    </>
  );
}
```

- [ ] **Step 3: `src/components/mobile/SegmentScreen.tsx`**

```tsx
"use client";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { clock } from "@/lib/dims";
import { MODE_LABEL, MODE_WORKFLOW, MODEL_LABEL, VIDEO_MODELS, type SegmentMode } from "@/lib/labels";
import { featureOn, resFloorIssue } from "@/lib/recipes";
import { MAX_AUDIO_REFS } from "@/lib/ref-voices";
import type { ActiveJob, Segment } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";
import { api } from "../api";
import { insertToken } from "../ui/insert-token";
import { continuesTake } from "../videos/pick";
import { outputLabel, segIndex, segmentJobs, segSubjects, segVoices, voiceShort } from "../vm";
import { useGenerate } from "./generate";
import { MIcon, Spin } from "./MIcon";
import { genNote, segBlocker, segStale, segView, staleText, videoSegs, videoShort, voiceBindRows, voiceFull, type SegView } from "./mvm";
import { useM } from "./shell";
import { chipStyle, DANGER, Missing, MSeg, ResThumb, SEG_VIS, Switch, TopBar, TYPE_VIS, useDraft } from "./ui";

const DURS = [5, 8, 10, 15];
const MODES: SegmentMode[] = ["text", "frames", "ref"];
const PH: Record<SegmentMode, string> = { ref: "用 @1 @2 指代引用素材，例如：@1 撑着 @2 站在雨里…", frames: "描述从首帧到尾帧的运动与变化…", text: "描述画面、运动与镜头…" };
/** Quoted lines: outside 引用 H3 voices them itself (design 「切换到引用模式」). */
const hasQuote = (t: string) => /[“「"][^”」"]+[”」"]/.test(t);
const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
/** A picture's short name in the design: 「阿离_正面立绘.png」 → 阿离. */
const shortName = (n: string) => baseName(n).replace(/_.*$/, "");
const title: React.CSSProperties = { fontWeight: 800, fontSize: 16 };
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, minHeight: 56, padding: "0 12px 0 14px" };
const xBtn: React.CSSProperties = { position: "absolute", right: 0, top: 0, width: 40, height: 40, padding: 0, border: 0, background: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" };
const xDot: React.CSSProperties = { width: 24, height: 24, borderRadius: "50%", background: "color-mix(in srgb,var(--color-neutral-900) 55%,transparent)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" };
const infoBox: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", borderRadius: 10, fontSize: 12, lineHeight: 1.5 };

/** The preview (design ed.pv*): the take, ComfyUI's live preview while sampling, the queue place, or the error. */
function Preview({ seg, view, job }: { seg: Segment; view: SegView; job: ActiveJob | undefined }) {
  const vis = SEG_VIS[view.k];
  const box: React.CSSProperties = { position: "relative", aspectRatio: "16/9", borderRadius: 12, overflow: "hidden", background: view.k === "done" ? "#000" : vis.thBg, color: vis.thFg, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 13 };
  if (view.k === "done" && seg.outputFile) {
    return <div style={box}><video key={seg.outputFile} src={fileUrl(seg.outputFile)!} poster={fileUrl(seg.thumb) ?? undefined} controls playsInline preload="metadata" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></div>;
  }
  if (view.k === "running") {
    const p = job?.preview;
    return (
      <div style={box}>
        {p && job ? <img src={`/api/jobs/${job.id}/preview?at=${p.at}`} alt="实时预览" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} /> : <><Spin size={22} /><span>等待 ComfyUI 预览…</span></>}
        <span style={{ position: "absolute", right: 10, top: 10, display: "flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 6, background: "rgba(10,14,20,.72)", color: "#fff", fontSize: 11, fontWeight: 800, letterSpacing: ".06em" }}>
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#8fb3d6" }} />LIVE · {view.progress}%
        </span>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", flexDirection: "column", gap: 6, padding: "8px 12px 10px", background: "rgba(10,14,20,.72)", color: "#fff", fontSize: 11 }}>
          <span>ComfyUI · {p?.total ? `采样 ${p.step}/${p.total} 步` : "准备中"}</span>
          <span style={{ height: 3, borderRadius: 2, background: "color-mix(in srgb,#fff 30%,transparent)", position: "relative" }}>
            <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 2, width: `${view.progress}%`, background: "#8fb3d6" }} />
          </span>
        </div>
      </div>
    );
  }
  if (view.k === "queued") return <div style={box}><Spin size={22} /><span>ComfyUI 排队中{view.queuePos ? ` · 第 ${view.queuePos} 位` : ""}</span></div>;
  if (view.k === "failed") return <div style={box}><MIcon name="x" size={28} /><span style={{ padding: "0 16px", textAlign: "center" }}>生成失败：{seg.error ?? "未知错误"}</span></div>;
  return <div style={box}><MIcon name="film" size={28} /><span>尚未生成</span></div>;
}

/**
 * 片段编辑 (design isSeg): preview, mode, materials with each picture's 音色, prompt with 原文 / 改写稿, settings, and
 * the bottom bar (cost and what is left; 生成 / 终止 / 申请额度). While it generates everything above the bar is locked
 * (closure 03).
 */
export function SegmentScreen() {
  const { id: videoId, seg: segId } = useParams<{ id: string; seg: string }>();
  const m = useM();
  const { state } = m;
  const gen = useGenerate();
  const siblings = videoSegs(state.segments, videoId);
  const index = siblings.findIndex((s) => s.id === segId);
  const seg = m.hidden.has(segId) ? undefined : siblings[index];
  const video = state.videos.find((v) => v.id === videoId);
  const patch = (p: Record<string, unknown>) => m.run(api.patch<{ segment: Segment }>(`/api/segments/${segId}`, p));
  const name = useDraft(seg?.name ?? "", (v) => patch({ name: v.trim() || `片段 ${index + 1}` }), null);
  const prompt = useDraft(seg?.prompt ?? "", (v) => patch({ prompt: v }));
  const rwText = useDraft(seg?.rewrite?.text ?? "", (v) => patch({ rewriteText: v }));
  const [tab, setTab] = useState<"orig" | "rw">("orig");
  const caret = useRef<{ a: number; b: number } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // 返回片段 from the pack page (design rt.back): ?voice=<picture> reopens 选择音色 for it.
  useEffect(() => {
    const pic = new URLSearchParams(window.location.search).get("voice");
    if (!pic) return;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    m.openSheet({ k: "voice", segId, resId: pic });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!seg || !video) return <Missing back={video ? videoShort(video.name) : "视频"} onBack={() => m.go(video ? `/mobile/v/${videoId}` : "/mobile")} text="片段不存在或已删除" />;

  const view = segView(seg, video, index, state.jobs);
  const vis = SEG_VIS[view.k];
  const jobs = segmentJobs(state.jobs, seg.id);
  const locked = view.k === "running" || view.k === "queued";
  const subjects = segSubjects(seg, state.subjects);
  const rv = segVoices(seg, state.resources);
  const res = (rid: string | null) => (rid ? state.resources.find((r) => r.id === rid) : undefined);
  const rewriteOn = featureOn(state.config, "rewrite");
  const rw = rewriteOn ? seg.rewrite : null;
  const useRw = rw?.use === "rw";
  const stale = rw ? segStale(seg, state) : [];
  const ptab = rw ? tab : "orig";
  const rwBusy = m.rwBusy === seg.id;
  const rwModel = state.config.rwModel || state.config.models[0]?.name || "AI";
  const opensOnPrev = continuesTake(seg, index, siblings[index - 1]);
  const blocker = segBlocker(seg, { resources: state.resources, subjects: subjects.length, opensOnPrev, rewriteOn, resIssue: resFloorIssue(state.config, seg.mode, seg.model, video.res) });
  const requested = state.quotaRequest?.status === "pending";
  const note = genNote({ view, blocker, dur: seg.durationSec, quota: m.quota, requested, model: MODEL_LABEL[seg.model], workflow: MODE_WORKFLOW[seg.mode], rw: !useRw ? "none" : stale.length ? "stale" : "rw" });
  const durs = DURS.includes(seg.durationSec) ? DURS : [...DURS, seg.durationSec].sort((a, b) => a - b);
  const bind = voiceBindRows(seg, state.resources);
  const playing = m.player.playingId;
  const armed = m.arm === `cx:seg:${seg.id}`;

  const generate = async () => {
    await Promise.all([prompt.settled(), rwText.settled(), name.settled()]);
    await gen.generate(seg.id);
  };
  const cancel = () => m.armOr(`cx:seg:${seg.id}`, () => void m.run(Promise.all(jobs.map((j) => api.post("/api/queue/cancel", { jobId: j.id }))), "已终止 · 预占的额度已释放"));
  const rewrite = async () => {
    await prompt.settled();
    const out = await gen.rewrite(seg.id);
    if (!out) return;
    setTab("rw");
    m.toast(out.rewrite?.use === "rw" ? "改写完成 · 生成将使用改写稿" : "改写完成 · 可在「生成使用」里选改写稿");
  };
  // Closure 01: the server drops the removed material's @n and renumbers the rest; 撤销 puts refs, prompt and 音色 back.
  const removeRef = async (rid: string) => {
    const old = { refs: seg.refs, prompt: seg.prompt, refVoice: seg.refVoice };
    const i = seg.refs.indexOf(rid);
    const r = res(rid);
    await prompt.settled();
    const out = await patch({ refs: seg.refs.filter((x) => x !== rid) });
    if (!out) return;
    const synced = out.segment.prompt !== old.prompt ? " · 提示词编号已同步" : "";
    m.toast(`已移除 @${i + 1} ${r ? shortName(r.name) : "素材"}${seg.refVoice[rid] ? "及其音色" : ""}${synced}`, { label: "撤销", fn: () => void patch(old) });
  };
  const clearRw = async () => {
    const old = seg.rewrite;
    if (!old || !(await patch({ rewrite: null }))) return;
    setTab("orig");
    m.toast("已清除改写稿 · 生成将使用原文", { label: "撤销", fn: () => void patch({ rewrite: old }) });
  };
  const insert = (tag: string) => {
    if (ptab !== "orig") setTab("orig");
    const v = prompt.value;
    const c = caret.current ?? { a: v.length, b: v.length };
    const { value, caret: at } = insertToken(v, tag, Math.min(c.a, v.length), Math.min(c.b, v.length));
    prompt.set(value);
    caret.current = { a: at, b: at };
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(at, at);
    });
  };

  // The 音色 bar under a picture (design r.vc): its 音色 and <Audio N>, why it is left out, or 选择音色.
  const voiceBar = (rid: string) => {
    const s = rv.states[rid];
    const full = s ? null : voiceFull(seg, rid, state.resources, subjects.length);
    const pick = () => m.openSheet({ k: "voice", segId: seg.id, resId: rid });
    const bg = s?.state === "on" ? "var(--color-accent-100)" : s?.state === "deleted" ? `color-mix(in srgb,${DANGER} 9%,transparent)` : "var(--color-neutral-100)";
    const v = s?.state !== "deleted" ? s?.voice : undefined;
    return (
      <div style={{ margin: 6, minHeight: 40, display: "flex", alignItems: "center", gap: 4, padding: "0 4px", borderRadius: 9, background: bg }}>
        {v ? (
          <>
            <button onClick={() => m.player.toggle(v.id, fileUrl(v.file))} aria-label="试听音色" style={{ width: 32, height: 32, flex: "none", borderRadius: "50%", border: 0, padding: 0, background: "var(--color-surface)", color: "var(--color-accent-800)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name={playing === v.id ? "pause" : "play"} size={13} /></button>
            <button onClick={pick} style={{ flex: 1, minWidth: 0, height: 36, padding: "0 2px", border: 0, background: "none", font: "inherit", fontSize: 12, fontWeight: 700, textAlign: "left", color: "var(--color-neutral-800)", cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{voiceShort(v.name)}</button>
            {!v.description.trim() && <button onClick={() => m.openSheet({ k: "preview", resId: v.id })} title="音色描述为空 · 点击补写" aria-label="补写音色描述" style={{ flex: "none", width: 28, height: 32, padding: 0, border: 0, background: "none", display: "flex", alignItems: "center", justifyContent: "center", color: DANGER, cursor: "pointer" }}><MIcon name="warn" size={13} /></button>}
            {s!.state === "on"
              ? <span style={{ flex: "none", fontSize: 10, fontWeight: 800, padding: "1px 5px", borderRadius: 4, background: "var(--color-accent-800)", color: "var(--color-bg)" }}>A{s!.audio}</span>
              : <span style={{ flex: "none", fontSize: 10, fontWeight: 800, color: DANGER, paddingRight: 2 }}>{s!.state === "audFull" ? "音频已满" : "引用已满"}</span>}
          </>
        ) : s?.state === "deleted" ? (
          <>
            <span style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 4, paddingLeft: 4, fontSize: 11, fontWeight: 700, color: DANGER, whiteSpace: "nowrap" }}><MIcon name="warn" size={13} />音色已删除</span>
            <button onClick={pick} className="m-link" style={{ flex: "none", height: 36, padding: "0 8px", fontSize: 13, fontWeight: 800 }}>重选</button>
          </>
        ) : full ? (
          <span style={{ flex: 1, display: "flex", alignItems: "center", gap: 5, padding: "0 6px", fontSize: 11, color: "var(--color-neutral-600)" }}><MIcon name="mic" size={14} />{rv.audioCount >= MAX_AUDIO_REFS ? `音频位已满 ${MAX_AUDIO_REFS}/${MAX_AUDIO_REFS}` : `引用已满 ${MAX_REFS}/${MAX_REFS}`}</span>
        ) : (
          <button onClick={pick} className="m-link" style={{ flex: 1, height: 36, display: "flex", alignItems: "center", gap: 6, padding: "0 6px", fontSize: 13, fontWeight: 700 }}><MIcon name="mic" size={14} />选择音色</button>
        )}
      </div>
    );
  };
  const refCard = (rid: string, i: number) => {
    const r = res(rid);
    const isA = r?.type === "audio" || r?.type === "voice";
    return (
      <div key={rid} style={{ display: "flex", flexDirection: "column", minWidth: 0, borderRadius: 12, overflow: "hidden", background: "var(--color-surface)", boxShadow: "var(--shadow-sm)" }}>
        <ResThumb r={r ?? { type: "image", thumb: null }} icon={isA ? 0 : 28} style={{ aspectRatio: "4/3", ...(r ? {} : { background: `color-mix(in srgb,${DANGER} 8%,var(--color-surface))`, color: DANGER }) }}>
          {r && isA && (
            <button onClick={() => m.player.toggle(rid, fileUrl(r.file))} aria-label="试听" style={{ position: "relative", width: 44, height: 44, borderRadius: "50%", border: 0, background: "var(--color-surface)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "var(--shadow-sm)", cursor: "pointer" }}>
              <MIcon name={playing === rid ? "pause" : "play"} size={16} />
            </button>
          )}
          <span style={{ position: "absolute", left: 6, top: 6, fontWeight: 800, fontSize: 12, padding: "1px 6px", borderRadius: 5, background: "var(--color-accent)", color: "#fff" }}>@{i + 1}</span>
          <button onClick={() => void removeRef(rid)} aria-label={`移除 @${i + 1}`} style={xBtn}><span style={xDot}><MIcon name="x" size={13} w={2} /></span></button>
        </ResThumb>
        <div style={{ padding: "7px 9px 0", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r ? baseName(r.name) : "素材已删除"}</div>
        {!r && <div style={{ padding: "2px 9px 9px", fontSize: 11, lineHeight: 1.4, color: DANGER }}>已从资源包删除 · 移除后可生成</div>}
        {r && isA && <div style={{ padding: "2px 9px 9px", fontSize: 11, color: "var(--color-neutral-600)" }}>{r.type === "voice" ? "音色 · 画外" : "音频"} · {clock(r.durationSec ?? 0)}</div>}
        {r?.type === "image" && voiceBar(rid)}
        {r?.type === "video" && <div style={{ height: 9 }} />}
      </div>
    );
  };
  const frameSlot = (slot: "first" | "last", col: number) => {
    const rid = slot === "first" ? seg.firstRes : seg.lastRes;
    const r = res(rid);
    const missing = !!rid && !r;
    const label = slot === "first" ? (opensOnPrev ? "首帧 · 由上一片段末尾代替" : "首帧") : "尾帧 · 可选";
    return (
      <div style={{ gridRow: 1, gridColumn: col, display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-neutral-700)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
        <div style={{ position: "relative" }}>
          <button onClick={() => m.openSheet({ k: "pick", segId: seg.id, slot })} aria-label={`选择${slot === "first" ? "首帧" : "尾帧"}`}
            style={{ position: "relative", width: "100%", aspectRatio: "16/9", padding: 0, borderRadius: 10, border: `1.5px ${r ? "solid" : "dashed"} ${missing ? DANGER : r ? "var(--color-divider)" : "var(--color-neutral-400)"}`, background: r ? TYPE_VIS.image.bg : "var(--color-surface)", color: missing ? DANGER : r ? TYPE_VIS.image.fg : "var(--color-neutral-600)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, font: "inherit", fontSize: 12, cursor: "pointer", overflow: "hidden" }}>
            {r?.thumb
              ? <img src={fileUrl(r.thumb)!} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
              : <><MIcon name={missing ? "warn" : "image"} size={r ? 24 : 20} /><span style={{ fontWeight: 600 }}>{missing ? "图片已删除 · 重选" : r ? "" : "选择图片"}</span></>}
          </button>
          {rid && <button onClick={() => void patch(slot === "first" ? { firstRes: null } : { lastRes: null })} aria-label="清除" style={{ ...xBtn, width: 36, height: 36 }}><span style={{ ...xDot, width: 22, height: 22 }}><MIcon name="x" size={13} w={2} /></span></button>}
        </div>
        <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r ? baseName(r.name) : ""}</span>
      </div>
    );
  };
  const chips = seg.mode === "ref" && ptab === "orig" ? seg.refs.map((rid, i) => ({ at: `@${i + 1}`, name: shortName(res(rid)?.name ?? "已删除") })) : [];
  const toggles = [
    { label: "人脸修复", sub: "生成后修复增强画面中的人脸", on: seg.faceFix, dis: false, toggle: () => void patch({ faceFix: !seg.faceFix }) },
    { label: "Motion 衔接前一片段", sub: index === 0 ? "第一个片段没有前一片段" : "延续上一片段末尾的运动", on: index > 0 && seg.motion, dis: index === 0, toggle: () => void patch({ motion: !seg.motion }) },
  ];

  return (
    <>
      <TopBar back={videoShort(video.name)} onBack={() => m.go(`/mobile/v/${videoId}`)} title={<><span style={{ color: "var(--color-accent-700)" }}>{segIndex(index)}</span> {seg.name}</>}
        right={<button className="m-link" onClick={() => m.openSheet({ k: "segMore", segId: seg.id })} aria-label="片段操作" style={{ flex: "none", width: 96, height: 44, display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: 10 }}><MIcon name="more" size={22} w={2.2} /></button>} />
      <div className="m-scroll" style={{ padding: "14px 16px 24px", display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Preview seg={seg} view={view} job={jobs[0]} />
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--color-neutral-600)" }}>
            <span style={chipStyle(vis.chipBg, vis.chipFg)}>{view.label}</span>
            {view.modified && <span style={chipStyle(`color-mix(in srgb,${DANGER} 12%,transparent)`, DANGER)}>已修改 · 未重新生成</span>}
            <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{outputLabel(video)} · {seg.durationSec} 秒 · {MODEL_LABEL[seg.model]}</span>
          </div>
          {locked && <div style={{ ...infoBox, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)" }}><MIcon name="info" size={14} /><span style={{ flex: 1 }}>生成中，参数已锁定，保证成片与设置一致。终止后可修改。</span></div>}
        </div>

        <div aria-disabled={locked} style={{ display: "flex", flexDirection: "column", gap: 18, pointerEvents: locked ? "none" : "auto", opacity: locked ? 0.5 : 1 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <input className="m-field" aria-label="片段名称" placeholder="片段名称" value={name.value} onChange={(e) => name.set(e.target.value)} onFocus={name.onFocus} onBlur={name.onBlur} style={{ width: "100%", minHeight: 44, padding: "0 12px", fontWeight: 700 }} />
            <MSeg value={seg.mode} onChange={(mode) => void patch({ mode })} options={MODES.map((k) => ({ value: k, label: <><MIcon name={k} size={14} />{MODE_LABEL[k]}</> }))} />
          </div>

          {seg.mode === "ref" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ ...title, flex: 1 }}>引用素材</span>
                <span style={{ fontSize: 12, color: subjects.length + rv.total >= MAX_REFS ? DANGER : "var(--color-neutral-700)" }}>引用 <b>{subjects.length + rv.total}</b>/{MAX_REFS}</span>
                <span style={{ fontSize: 12, color: rv.audioCount >= MAX_AUDIO_REFS ? DANGER : "var(--color-neutral-700)" }}>音频 <b>{rv.audioCount}</b>/{MAX_AUDIO_REFS}</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 }}>
                {seg.refs.map(refCard)}
                <button onClick={() => m.openSheet({ k: "pick", segId: seg.id, slot: "ref" })} style={{ minHeight: 150, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, border: "1.5px dashed var(--color-neutral-400)", background: "none", font: "inherit", fontSize: 14, fontWeight: 700, color: "var(--color-accent-700)", cursor: "pointer" }}><MIcon name="plus" size={20} /><span>添加素材</span></button>
              </div>
              {bind.show && (
                <div style={{ display: "flex", flexDirection: "column", gap: 7, padding: "11px 12px", borderRadius: 12, background: "var(--color-neutral-100)", border: "1px solid var(--color-divider)" }}>
                  <span style={{ fontSize: 12, fontWeight: 800, color: "var(--color-neutral-700)" }}>音色绑定 · 写入提示词</span>
                  {bind.rows.map((b) => (
                    <div key={b.at} style={{ display: "flex", alignItems: "baseline", gap: 6, fontSize: 13, lineHeight: 1.45 }}>
                      <b style={{ flex: "none", color: "var(--color-accent-700)" }}>{b.at}</b>
                      <span style={{ flex: 1, minWidth: 0 }}>{b.who} → <span style={{ fontWeight: 700, color: b.ok ? "var(--color-text)" : DANGER }}>{b.to}</span></span>
                      <span style={{ flex: "none", fontSize: 11, color: "var(--color-neutral-600)" }}>{b.audio}</span>
                    </div>
                  ))}
                  <span style={{ fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>{bind.note}</span>
                </div>
              )}
            </div>
          )}

          {seg.mode === "frames" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <span style={title}>首尾帧</span>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 20px minmax(0,1fr)", gap: 6, alignItems: "center" }}>
                {frameSlot("first", 1)}
                <div style={{ gridRow: 1, gridColumn: 2, color: "var(--color-neutral-500)", display: "flex", justifyContent: "center" }}><MIcon name="arrow" size={16} /></div>
                {frameSlot("last", 3)}
              </div>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 36 }}>
              <span style={title}>提示词</span>
              {rw && <MSeg small value={ptab} onChange={setTab} options={[{ value: "orig", label: "原文", dot: !useRw }, { value: "rw", label: "改写稿", dot: useRw }]} />}
              <span style={{ flex: 1 }} />
              {rewriteOn && <button className="btn btn-secondary" onClick={() => void rewrite()} disabled={!!m.rwBusy || !prompt.value.trim()} title="基于原文、素材和音色改写" style={{ minHeight: 36, fontSize: 13, padding: "6px 12px", gap: 5 }}><MIcon name="sparkle" size={14} />AI 改写</button>}
            </div>
            {chips.length > 0 && (
              <div className="m-hscroll" style={{ alignItems: "center", paddingBottom: 2 }}>
                <span style={{ flex: "none", fontSize: 12, color: "var(--color-neutral-600)" }}>插入</span>
                {chips.map((c) => (
                  <button key={c.at} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(c.at)} style={{ flex: "none", display: "flex", alignItems: "center", gap: 4, height: 34, padding: "0 11px", borderRadius: 17, border: "1px solid var(--color-divider)", background: "var(--color-surface)", font: "inherit", fontSize: 13, color: "var(--color-text)", whiteSpace: "nowrap", cursor: "pointer" }}>
                    <b style={{ color: "var(--color-accent-700)" }}>{c.at}</b>{c.name}
                  </button>
                ))}
              </div>
            )}
            <div style={{ position: "relative" }}>
              {ptab === "orig" ? (
                <textarea ref={box} className="input" aria-label="提示词原文" placeholder={PH[seg.mode]} value={prompt.value} onFocus={prompt.onFocus} onBlur={prompt.onBlur}
                  onChange={(e) => { prompt.set(e.target.value); caret.current = { a: e.target.selectionStart, b: e.target.selectionEnd }; }}
                  onSelect={(e) => { caret.current = { a: e.currentTarget.selectionStart, b: e.currentTarget.selectionEnd }; }}
                  style={{ width: "100%", boxSizing: "border-box", minHeight: 128, lineHeight: 1.55 }} />
              ) : (
                <textarea className="input" aria-label="改写稿" value={rwText.value} onChange={(e) => rwText.set(e.target.value)} onFocus={rwText.onFocus} onBlur={rwText.onBlur}
                  style={{ width: "100%", boxSizing: "border-box", minHeight: 200, lineHeight: 1.55, background: "var(--color-accent-100)" }} />
              )}
              {rwBusy && <div style={{ position: "absolute", inset: 0, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 82%,transparent)", fontSize: 13, fontWeight: 600, color: "var(--color-accent-700)" }}><Spin size={16} />{rwModel} 改写中…</div>}
            </div>
            {rw && stale.length > 0 && !rwBusy && (
              <div style={{ ...infoBox, padding: "9px 10px 9px 12px", background: "var(--color-accent-100)", color: "var(--color-accent-800)" }}>
                <MIcon name="warn" size={13} /><span style={{ flex: 1 }}>改写稿已过期：{staleText(stale)}。重新改写后才会生效。</span>
                <button onClick={() => void rewrite()} style={{ flex: "none", height: 36, padding: "0 10px", borderRadius: 8, border: 0, background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-accent-800)", cursor: "pointer" }}>重新改写</button>
              </div>
            )}
            {rw && (
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 13, color: "var(--color-neutral-700)" }}>生成使用</span>
                <MSeg small value={rw.use} onChange={(u) => void patch({ rewriteUse: u })} options={[{ value: "orig", label: "原文" }, { value: "rw", label: "改写稿" }]} />
                <span style={{ flex: 1 }} />
                <button onClick={() => void clearRw()} style={{ height: 36, padding: "0 4px", border: 0, background: "none", font: "inherit", fontSize: 13, color: "var(--color-neutral-700)", cursor: "pointer" }}>清除改写稿</button>
              </div>
            )}
            {seg.mode !== "ref" && !seg.swDismiss && hasQuote(prompt.value) && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px", borderRadius: 10, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 12, lineHeight: 1.5 }}>
                <div style={{ display: "flex", gap: 6 }}><span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="info" size={14} /></span><span>提示词里有台词。当前模式由 H3 自动配音，声音不可控；要固定音色，请切换到引用模式，在人物图片上选择音色。</span></div>
                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <button onClick={() => void patch({ swDismiss: true })} style={{ height: 36, padding: "0 12px", border: 0, borderRadius: 8, background: "none", font: "inherit", fontSize: 13, color: "var(--color-accent-800)", cursor: "pointer" }}>不再提示</button>
                  <button onClick={async () => { if (await patch({ mode: "ref" })) m.toast("已切换到引用模式 · 在人物图片上选择音色"); }} style={{ height: 36, padding: "0 12px", border: 0, borderRadius: 8, background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-accent-800)", cursor: "pointer" }}>切换到引用模式</button>
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)" }}>
            <div style={row}><span style={{ flex: 1, fontSize: 15 }}>时长</span><MSeg small value={seg.durationSec} onChange={(d) => void patch({ durationSec: d })} options={durs.map((d) => ({ value: d, label: `${d}s` }))} /></div>
            <div style={{ ...row, borderTop: "1px solid var(--color-divider)" }}>
              <span style={{ flex: 1, fontSize: 15 }}>模型</span>
              <select className="m-field" aria-label="模型" value={seg.model} onChange={(e) => void patch({ model: e.target.value })} style={{ minHeight: 40, padding: "0 10px", borderRadius: 8 }}>
                {VIDEO_MODELS.map((v) => <option key={v} value={v}>{MODEL_LABEL[v]}</option>)}
              </select>
            </div>
            {toggles.map((t) => (
              <div key={t.label} style={{ ...row, padding: "6px 12px 6px 14px", borderTop: "1px solid var(--color-divider)", opacity: t.dis ? 0.45 : 1 }}>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}><span style={{ fontSize: 15 }}>{t.label}</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{t.sub}</span></div>
                <Switch on={t.on} onClick={t.toggle} disabled={t.dis} label={t.label} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 12, padding: "10px 16px max(env(safe-area-inset-bottom), 8px)", borderTop: "1px solid var(--color-divider)", background: "var(--color-bg)" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: note.tone === "danger" ? DANGER : note.tone === "muted" ? "var(--color-neutral-700)" : "var(--color-text)" }}>{note.note1}</span>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{note.note2}</span>
        </div>
        {locked && <button className="btn btn-secondary" onClick={cancel} style={{ minHeight: 48, padding: "0 18px", fontSize: 15, gap: 6, color: armed ? DANGER : "var(--color-neutral-800)" }}><MIcon name="stop" size={13} />{armed ? "确认终止" : "终止"}</button>}
        {!locked && note.over && <button className="btn btn-secondary" onClick={() => m.openSheet({ k: "quota" })} disabled={requested} style={{ minHeight: 48, padding: "0 18px", fontSize: 15 }}>{requested ? "已申请额度" : "申请额度"}</button>}
        {!locked && !note.over && (
          <button className="btn btn-primary" onClick={() => void generate()} disabled={!!blocker || !!m.rwBusy} style={{ minHeight: 48, padding: "0 22px", fontSize: 15, gap: 6 }}>
            <MIcon name="sparkle" size={17} />{seg.status === "done" ? "重新生成" : seg.status === "failed" ? "重试" : "生成"}
          </button>
        )}
      </div>
    </>
  );
}
```

- [ ] **Step 4: Page and sheets**

`src/app/mobile/v/[id]/s/[seg]/page.tsx`:
```tsx
import { SegmentScreen } from "@/components/mobile/SegmentScreen";

export default function Page() {
  return <SegmentScreen />;
}
```
`SheetHost.tsx`: add `import { MemorySheet, SegMoreSheet, StaleSheet } from "./SegSheets";` and above `{/* sheets */}`:
```tsx
        {sheet.k === "segMore" && <SegMoreSheet segId={sheet.segId} />}
        {sheet.k === "stale" && <StaleSheet segId={sheet.segId} />}
        {sheet.k === "memory" && <MemorySheet segId={sheet.segId} risk={sheet.risk} orig={sheet.orig} />}
```

- [ ] **Step 5: Typecheck, build, commit**

Run: `pnpm typecheck && pnpm vitest run src/components/mobile`
Expected: no type errors; tests pass.
Run: `pnpm build 2>&1 | tail -15`
Expected: the build succeeds.
```bash
git add src/components/mobile/generate.ts src/components/mobile/SegmentScreen.tsx src/components/mobile/sheets "src/app/mobile/v/[id]/s/[seg]/page.tsx"
git commit -m "feat(mobile): 片段编辑 — preview, materials and 音色, prompt / 改写稿, settings, 生成 with its questions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 12: Material picker, 选择音色, 录制音色 (with the HTTP fallback)

**Files:**
- Create: `src/components/mobile/sheets/PickSheet.tsx`, `src/components/mobile/sheets/VoiceSheet.tsx`, `src/components/mobile/sheets/RecordSheet.tsx`
- Modify: `src/components/mobile/sheets/SheetHost.tsx`

**Interfaces:**
- Consumes:
  - from Task 8: `addRefBlock`, `voiceFull`, `packOrder`, `videoSegs`;
  - from Task 9: `useM` (incl. `setGuard`, `returnTo`, `setReturnTo`, `latest`, `refresh`), the `Sheet` kinds `pick` / `voice` / `record`, `Bind`, `ReturnTo`;
  - from Task 2: `POST /api/packs/[id]/voices` accepting `录音.webm` / `录音.m4a`;
  - `toggleTag` (`src/components/voices/VoiceTags.tsx`).
- Produces: `PickSheet({ segId, slot })`, `VoiceSheet({ segId, resId })`, `RecordSheet({ packId, bind?, back? })`.
- Ruling, VoiceSheet's 「资源包」 link: it navigates to `/mobile/packs/<pack>?type=voice` with `returnTo` set. The pack page's 返回片段 goes to `…/s/<seg>?voice=<picture>`, and the segment page reopens 选择音色 from that query (Task 11).
- Ruling, recorded transcript: `text` is saved only for clips recorded on the page (the line was on screen). A file picked through the fallback gets no transcript (spec §6).

- [ ] **Step 1: `src/components/mobile/sheets/PickSheet.tsx`**

```tsx
"use client";
import { useRef, useState } from "react";
import { MAX_AUDIO_REFS } from "@/lib/ref-voices";
import type { Resource } from "@/lib/types";
import { MAX_REFS } from "@/lib/workflows/reference-inputs";
import { api } from "../../api";
import { segSubjects, segVoices } from "../../vm";
import { MIcon, Spin } from "../MIcon";
import { addRefBlock, packOrder } from "../mvm";
import { useM } from "../shell";
import { Badge, DANGER, ResThumb, SheetHead, TYPE_VIS } from "../ui";

const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
const ellipsis: React.CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const tile: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", minWidth: 0, cursor: "pointer" };

/**
 * 添加引用素材 / 选择首帧 / 选择尾帧 (design rp): materials pack by pack, the video's linked packs first; tapping an added
 * one removes it; 拍照 stores the photo in the pack shown and uses it at once.
 */
export function PickSheet({ segId, slot }: { segId: string; slot: "ref" | "first" | "last" }) {
  const m = useM();
  const { state } = m;
  const [packId, setPackId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cam = useRef<HTMLInputElement>(null);
  const seg = state.segments.find((s) => s.id === segId);
  const video = seg && state.videos.find((v) => v.id === seg.videoId);
  if (!seg || !video) return null;
  const isRef = slot === "ref";
  const order = packOrder(state.packs, video.packIds);
  const cur = order.find((p) => p.id === packId) ?? order[0];
  const subjects = segSubjects(seg, state.subjects).length;
  const rv = segVoices(seg, state.resources);
  const items = cur ? state.resources.filter((r) => r.packId === cur.id && r.status === "ready" && !m.hidden.has(r.id) && (isRef || r.type === "image")) : [];
  const setFrame = async (id: string) => {
    m.closeSheet();
    await m.run(api.patch(`/api/segments/${segId}`, slot === "first" ? { firstRes: id } : { lastRes: id }));
  };
  const pick = async (r: Resource) => {
    if (!isRef) return setFrame(r.id);
    if (seg.refs.includes(r.id)) return void (await m.run(api.patch(`/api/segments/${segId}`, { refs: seg.refs.filter((x) => x !== r.id) })));
    const why = addRefBlock(seg, r, state.resources, subjects);
    if (why) return m.toast(why);
    await m.run(api.patch(`/api/segments/${segId}`, { refs: [...seg.refs, r.id] }));
  };
  const shoot = async (file: File) => {
    if (!cur) return;
    setBusy(true);
    try {
      const up = await api.upload(file);
      const photo = (await api.post<{ resources: Resource[] }>(`/api/packs/${cur.id}/resources`, { uploads: [up] })).resources[0];
      const s = (await m.refresh()) ?? m.latest();
      const now = s.segments.find((x) => x.id === segId);
      if (!isRef) await setFrame(photo.id);
      else if (now) {
        const why = addRefBlock(now, photo, s.resources, subjects);
        if (why) m.toast(`已存入「${cur.name}」 · ${why}`);
        else await m.run(api.patch(`/api/segments/${segId}`, { refs: [...now.refs, photo.id] }), `已拍照并添加为 @${now.refs.length + 1}`);
      }
    } catch (e) {
      m.toast((e as Error).message);
    }
    setBusy(false);
  };
  const total = subjects + rv.total;
  return (
    <>
      <SheetHead title={isRef ? "添加引用素材" : slot === "first" ? "选择首帧" : "选择尾帧"} done onClose={m.closeSheet}
        sub={isRef ? <>引用 <b style={{ color: total >= MAX_REFS ? DANGER : "var(--color-text)" }}>{total}</b>/{MAX_REFS} · 音频 <b style={{ color: rv.audioCount >= MAX_AUDIO_REFS ? DANGER : "var(--color-text)" }}>{rv.audioCount}</b>/{MAX_AUDIO_REFS} · 再点一次可移除</> : undefined} />
      <div className="m-hscroll" style={{ flex: "none", margin: 0, paddingBottom: 10 }}>
        {order.map((p) => (
          <button key={p.id} className="m-chip" aria-pressed={p.id === cur?.id} onClick={() => setPackId(p.id)}>
            {video.packIds.includes(p.id) && <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-accent)" }} />}{p.name}
          </button>
        ))}
      </div>
      <div className="m-scroll" style={{ padding: "2px 16px 12px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
          {cur && (
            <button onClick={() => cam.current?.click()} disabled={busy} style={tile}>
              <div style={{ width: "100%", aspectRatio: "1", boxSizing: "border-box", borderRadius: 10, border: "1.5px dashed var(--color-neutral-400)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, color: "var(--color-accent-700)", fontSize: 13, fontWeight: 800 }}>
                {busy ? <Spin size={22} /> : <MIcon name="camera" size={22} />}{busy ? "上传中" : "拍照"}
              </div>
              <span style={{ fontSize: 11, color: "var(--color-neutral-600)", ...ellipsis }}>存入「{cur.name}」</span>
            </button>
          )}
          {items.map((r) => {
            const ai = seg.refs.indexOf(r.id);
            const added = isRef ? ai >= 0 : (slot === "first" ? seg.firstRes : seg.lastRes) === r.id;
            const blocked = isRef && !added && !!addRefBlock(seg, r, state.resources, subjects);
            return (
              <button key={r.id} onClick={() => void pick(r)} style={{ ...tile, opacity: blocked ? 0.4 : 1 }}>
                <ResThumb r={r} icon={22} style={{ width: "100%", aspectRatio: "1", borderRadius: 10, outline: added ? "2.5px solid var(--color-accent)" : "none", outlineOffset: 2 }}>
                  <Badge text={TYPE_VIS[r.type].label} />
                  {added && <span style={{ position: "absolute", left: 5, top: 5, minWidth: 22, height: 22, padding: "0 6px", boxSizing: "border-box", borderRadius: 6, background: "var(--color-accent)", color: "#fff", fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{isRef ? `@${ai + 1}` : "已选"}</span>}
                </ResThumb>
                <span style={{ fontSize: 12, ...ellipsis }}>{baseName(r.name)}</span>
              </button>
            );
          })}
        </div>
        {!items.length && <div style={{ padding: "24px 0", textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>{!cur ? "还没有资源包，先在「资源包」里新建一个" : isRef ? "这个资源包还没有素材" : "这个资源包没有图片"}</div>}
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void shoot(f); }} />
    </>
  );
}
```

- [ ] **Step 2: `src/components/mobile/sheets/VoiceSheet.tsx`**

```tsx
"use client";
import { clock } from "@/lib/dims";
import type { Resource } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../../api";
import { segIndex, segSubjects, voiceShort } from "../../vm";
import { MIcon } from "../MIcon";
import { videoSegs, voiceFull } from "../mvm";
import { useM } from "../shell";
import { DANGER, SheetHead } from "../ui";

const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
const shortName = (n: string) => baseName(n).replace(/_.*$/, "");
const banner: React.CSSProperties = { flex: "none", margin: "0 16px 10px", display: "flex", gap: 6, padding: "9px 12px", borderRadius: 10, fontSize: 12, lineHeight: 1.5 };

/**
 * 选择音色 (design vs, closures 04 / 05): every 音色 grouped by pack, with 试听 and 补写描述; 录制新音色 binds the new
 * voice to this picture; 移除音色 can be undone. 音色 only come from packs.
 */
export function VoiceSheet({ segId, resId }: { segId: string; resId: string }) {
  const m = useM();
  const { state } = m;
  const seg = state.segments.find((s) => s.id === segId);
  const pic = state.resources.find((r) => r.id === resId);
  if (!seg || !pic) return null;
  const cur = seg.refVoice[resId];
  const curGone = !!cur && !state.resources.some((r) => r.id === cur && r.type === "voice");
  const full = voiceFull(seg, resId, state.resources, segSubjects(seg, state.subjects).length);
  const at = `@${seg.refs.indexOf(resId) + 1}`;
  const label = shortName(pic.name);
  const voices = state.resources.filter((r) => r.type === "voice" && r.status === "ready" && !m.hidden.has(r.id));
  const groups = state.packs.map((p) => ({ p, items: voices.filter((v) => v.packId === p.id) })).filter((g) => g.items.length);
  const pack = state.packs.find((p) => p.id === pic.packId);
  const setVoices = (map: Record<string, string>) => m.run(api.patch(`/api/segments/${segId}`, { refVoice: map }));
  const choose = async (v: Resource) => {
    if (full) return m.toast("音频位已满，先移除一段音频素材");
    m.closeSheet();
    if (await setVoices({ ...seg.refVoice, [resId]: v.id })) m.toast(`${at} ${label} 的音色 → ${voiceShort(v.name)}`);
  };
  const unbind = async () => {
    const old = seg.refVoice;
    const next = { ...old };
    delete next[resId];
    m.closeSheet();
    if (await setVoices(next)) m.toast(`已移除 ${at} 的音色 · 改为 H3 自动配音`, { label: "撤销", fn: () => void setVoices(old) });
  };
  const goPacks = () => {
    const index = videoSegs(state.segments, seg.videoId).findIndex((s) => s.id === segId);
    m.setReturnTo({ segId, resId, at, label, videoId: seg.videoId, segLabel: `${segIndex(index)} ${seg.name}` });
    m.go(`/mobile/packs/${pic.packId}?type=voice`);
  };
  return (
    <>
      <SheetHead title="选择音色" sub={<><b style={{ color: "var(--color-accent-700)" }}>{at}</b> {baseName(pic.name)} · 本片段的音频引用</>} onClose={m.closeSheet} />
      {curGone && <div style={{ ...banner, background: `color-mix(in srgb,${DANGER} 10%,transparent)`, color: DANGER }}><span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="warn" size={13} /></span>原音色已从资源包删除。重新选择前，这个人物由 H3 自动配音。</div>}
      {full && <div style={{ ...banner, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)" }}><span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="info" size={14} /></span>{full}</div>}
      <div className="m-scroll" style={{ padding: "0 16px 8px", display: "flex", flexDirection: "column", gap: 8 }}>
        {groups.map(({ p, items }) => (
          <div key={p.id} style={{ display: "contents" }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: "var(--color-neutral-600)", padding: "6px 2px 0" }}>{p.name}</span>
            {items.map((v) => {
              const isCur = cur === v.id;
              return (
                <div key={v.id} role="button" tabIndex={0} aria-label={`选用 ${v.name}`} onClick={() => void choose(v)}
                  style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 64, padding: "10px 12px", borderRadius: 12, border: `1.5px solid ${isCur ? "var(--color-accent)" : "transparent"}`, background: isCur ? "var(--color-accent-100)" : "var(--color-surface)", opacity: full && !isCur ? 0.5 : 1, cursor: "pointer" }}>
                  <button onClick={(e) => { e.stopPropagation(); m.player.toggle(v.id, fileUrl(v.file)); }} aria-label="试听" style={{ flex: "none", width: 44, height: 44, borderRadius: "50%", border: 0, background: "var(--color-accent-100)", color: "var(--color-accent-800)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                    <MIcon name={m.player.playingId === v.id ? "pause" : "play"} size={16} />
                  </button>
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontWeight: 800, fontSize: 15 }}>{v.name}</span>
                    <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{[v.meta.lang, v.durationSec ? clock(v.durationSec) : null].filter(Boolean).join(" · ")}</span>
                    {v.description.trim() ? (
                      <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--color-neutral-700)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{v.description}</span>
                    ) : (
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, color: DANGER }}><MIcon name="warn" size={13} />缺音色描述，贴近度会下降</span>
                        <button onClick={(e) => { e.stopPropagation(); m.openSheet({ k: "preview", resId: v.id, back: { k: "voice", segId, resId } }); }}
                          style={{ height: 30, padding: "0 10px", borderRadius: 15, border: `1px solid ${DANGER}`, background: "none", font: "inherit", fontSize: 12, fontWeight: 800, color: DANGER, cursor: "pointer" }}>补写描述</button>
                      </div>
                    )}
                  </div>
                  {isCur && <span style={{ flex: "none", color: "var(--color-accent)" }}><MIcon name="check" size={22} w={2} /></span>}
                </div>
              );
            })}
          </div>
        ))}
        {!groups.length && <div style={{ padding: "18px 0", textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>还没有音色，录一段吧</div>}
      </div>
      <div style={{ flex: "none", display: "flex", flexDirection: "column", gap: 10, padding: "12px 16px 6px", borderTop: "1px solid var(--color-divider)" }}>
        <div style={{ display: "flex", gap: 8 }}>
          {!full && <button className="btn btn-secondary" onClick={() => m.openSheet({ k: "record", packId: pic.packId, bind: { segId, resId, at, label }, back: { k: "voice", segId, resId } })} style={{ flex: 1, minHeight: 46, justifyContent: "center", fontSize: 15, gap: 6 }}><MIcon name="mic" size={14} />录制新音色</button>}
          {cur && <button className="btn btn-secondary" onClick={() => void unbind()} style={{ flex: 1, minHeight: 46, justifyContent: "center", fontSize: 15 }}>移除音色</button>}
        </div>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 2, fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>
          <span>音色只来自资源包；新录的存入「{pack?.name ?? ""}」。管理全部音色去</span>
          <button onClick={goPacks} className="m-link" style={{ height: 32, padding: "0 2px", fontSize: 12, fontWeight: 800 }}>「资源包」</button>
        </div>
      </div>
    </>
  );
}
```

- [ ] **Step 3: `src/components/mobile/sheets/RecordSheet.tsx`**

```tsx
"use client";
import { useEffect, useRef, useState } from "react";
import { clock } from "@/lib/dims";
import type { Resource } from "@/lib/types";
import { api } from "../../api";
import { segSubjects, segVoices } from "../../vm";
import { toggleTag } from "../../voices/VoiceTags";
import { MIcon } from "../MIcon";
import { voiceFull } from "../mvm";
import { useM, type Bind, type ReturnTo, type Sheet } from "../shell";
import { DANGER } from "../ui";

/** The line to read (design REC_TEXT); saved as the 音色's transcript when recorded on this page. */
const REC_TEXT = "夜色压低了整座城市，雨声把所有脚步都藏了起来。";
const TAGS: [string, string[]][] = [
  ["人物", ["少女", "青年女性", "青年男性", "中年男性", "中年女性", "老人", "儿童"]],
  ["质感", ["清冷", "温暖", "沙哑", "低沉", "明亮", "气声"]],
  ["语气", ["克制", "紧张", "慵懒", "坚定", "俏皮"]],
  ["语速", ["语速偏慢", "语速适中", "语速偏快"]],
];
const MIN_MS = 3000;
const BARS = 32;
/** getUserMedia and MediaRecorder need a secure context: HTTPS or localhost, not http://100.64.0.16. */
const canRecordHere = (): boolean => typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
/** Android Chrome records WebM Opus, iOS Safari MP4 / AAC (sent as .m4a); the server keeps WebM as WAV (Task 2). */
function recFormat(): { mime: string; ext: string } {
  if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) return { mime: "audio/webm;codecs=opus", ext: "webm" };
  if (MediaRecorder.isTypeSupported("audio/mp4")) return { mime: "audio/mp4", ext: "m4a" };
  return { mime: "", ext: "webm" };
}
type Clip = { blob: Blob; filename: string; ms: number | null; url: string; recorded: boolean };
type Rec = { mr: MediaRecorder; ctx: AudioContext; raf: number; tick: ReturnType<typeof setInterval>; t0: number; discard: boolean };
const label: React.CSSProperties = { fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" };
const round = (size: number): React.CSSProperties => ({ flex: "none", width: size, height: size, borderRadius: "50%", border: "1px solid var(--color-divider)", background: "var(--color-surface)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" });

/**
 * 录制音色 (design 08, closure 04): read a line — at least 3 s, waveform, replay, re-record — then a name and the
 * required 音色描述 (tags fill it in). Where the page may not use the microphone (plain HTTP) it offers the system
 * recorder or a file instead. From a segment (`bind`) the new 音色 becomes that picture's, unless the audio slots are
 * full. An unsaved recording asks before the sheet closes.
 */
export function RecordSheet({ packId, bind, back }: { packId: string; bind?: Bind; back?: Sheet }) {
  const m = useM();
  const { setGuard } = m;
  const live = canRecordHere();
  const [recording, setRecording] = useState(false);
  const [ms, setMs] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array(BARS).fill(0.1));
  const [clip, setClip] = useState<Clip | null>(null);
  const [name, setName] = useState(bind ? `${bind.label} · ` : "");
  const [desc, setDesc] = useState("");
  const [ask, setAsk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState(false);
  const rec = useRef<Rec | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const pack = m.state.packs.find((p) => p.id === packId);
  const cleanName = name.trim().replace(/\s*·\s*$/, "");

  const stop = (discard = false) => {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    r.discard = discard;
    cancelAnimationFrame(r.raf);
    clearInterval(r.tick);
    void r.ctx.close().catch(() => undefined);
    if (r.mr.state !== "inactive") r.mr.stop();
    setRecording(false);
  };
  useEffect(() => () => { stop(true); audio.current?.pause(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);
  // Closing with something recorded asks first (design rc.ask); a take shorter than 3 s is just dropped.
  const dirty = recording || !!clip;
  useEffect(() => {
    setGuard(dirty && !ask ? () => {
      if (rec.current && Date.now() - rec.current.t0 < MIN_MS) {
        stop(true);
        return false;
      }
      stop();
      setAsk(true);
      return true;
    } : null);
  }, [dirty, ask, setGuard]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setGuard(null), [setGuard]);

  const start = async () => {
    audio.current?.pause();
    setPlaying(false);
    setClip(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const { mime, ext } = recFormat();
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const t0 = Date.now();
      const r: Rec = { mr, ctx, raf: 0, tick: setInterval(() => setMs(Date.now() - t0), 200), t0, discard: false };
      let frame = 0;
      const draw = () => {
        if (++frame % 4 === 0) {
          an.getByteTimeDomainData(buf);
          let peak = 0;
          for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128);
          setBars((b) => [...b.slice(1), Math.min(1, 0.12 + peak * 1.8)]);
        }
        r.raf = requestAnimationFrame(draw);
      };
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const took = Date.now() - t0;
        if (r.discard) return;
        if (took < MIN_MS) {
          setMs(0);
          m.toast("录音太短，至少 3 秒");
          return;
        }
        const blob = new Blob(chunks, { type: mr.mimeType || mime || "audio/webm" });
        setClip({ blob, filename: `录音.${ext}`, ms: took, url: URL.createObjectURL(blob), recorded: true });
      };
      rec.current = r;
      mr.start(250);
      setMs(0);
      setRecording(true);
      r.raf = requestAnimationFrame(draw);
    } catch {
      m.toast("无法使用麦克风，请在浏览器设置里允许录音");
    }
  };
  const play = () => {
    if (!clip) return;
    if (playing) {
      audio.current?.pause();
      setPlaying(false);
      return;
    }
    const a = new Audio(clip.url);
    audio.current = a;
    a.onended = () => setPlaying(false);
    void a.play().then(() => setPlaying(true), () => setPlaying(false));
  };
  // From the pack page with 「返回片段」 pending (design returnTo): the toast offers to use the new 音色 there.
  const useFor = async (rt: ReturnTo, voice: Resource) => {
    const seg = m.latest().segments.find((x) => x.id === rt.segId);
    if (seg) await m.run(api.patch(`/api/segments/${rt.segId}`, { refVoice: { ...seg.refVoice, [rt.resId]: voice.id } }), `${rt.at} ${rt.label} 的音色 → ${voice.name}`);
    m.setReturnTo(null);
    m.go(`/mobile/v/${rt.videoId}/s/${rt.segId}`);
  };
  const save = async () => {
    if (!clip || !cleanName || !desc.trim() || saving) return;
    setSaving(true);
    try {
      const up = await api.upload(new File([clip.blob], clip.filename, { type: clip.blob.type }));
      const { resource } = await api.post<{ resource: Resource }>(`/api/packs/${packId}/voices`, { ...up, name: cleanName, desc: desc.trim(), ...(clip.recorded ? { text: REC_TEXT } : {}) });
      let bound = false;
      if (bind) {
        const s = (await m.refresh()) ?? m.latest();
        const seg = s.segments.find((x) => x.id === bind.segId);
        if (seg && (segVoices(seg, s.resources).states[bind.resId] || !voiceFull(seg, bind.resId, s.resources, segSubjects(seg, s.subjects).length))) {
          await api.patch(`/api/segments/${bind.segId}`, { refVoice: { ...seg.refVoice, [bind.resId]: resource.id } });
          bound = true;
        }
      }
      await m.refresh();
      setGuard(null);
      m.closeSheet();
      const rt = m.returnTo;
      if (bind) m.toast(bound ? `已录制「${resource.name}」并用作 ${bind.at} ${bind.label} 的音色` : `已存入「${pack?.name ?? ""}」 · 音频位已满，未绑定`);
      else m.toast(`音色「${resource.name}」已存入「${pack?.name ?? ""}」`, rt ? { label: `用于 ${rt.at} ${rt.label}`, fn: () => void useFor(rt, resource) } : undefined);
    } catch (e) {
      m.toast((e as Error).message);
    }
    setSaving(false);
  };
  const shown = clip?.ms ?? ms;
  return (
    <>
      <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 10, padding: "4px 8px 6px 16px" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontWeight: 800, fontSize: 19 }}>录制音色</span>
          <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>存入「{pack?.name ?? ""}」</span>
          {bind && <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-accent-700)" }}>保存后直接用作 {bind.at} {bind.label} 的音色</span>}
        </div>
        <button onClick={m.closeSheet} aria-label="关闭" style={{ width: 44, height: 44, border: 0, background: "none", color: "var(--color-neutral-700)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="x" size={22} /></button>
      </div>
      {ask && (
        <div style={{ flex: "none", margin: "0 16px 10px", display: "flex", alignItems: "center", gap: 8, padding: "8px 8px 8px 12px", borderRadius: 10, background: `color-mix(in srgb,${DANGER} 10%,transparent)`, color: DANGER, fontSize: 13, fontWeight: 700 }}>
          <span style={{ flex: 1 }}>这段录音还没保存，要放弃吗？</span>
          <button onClick={() => setAsk(false)} style={{ height: 36, padding: "0 10px", borderRadius: 8, border: 0, background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-text)", cursor: "pointer" }}>继续编辑</button>
          <button onClick={() => { setGuard(null); if (back) m.openSheet(back); else m.closeSheet(); }} style={{ height: 36, padding: "0 10px", borderRadius: 8, border: 0, background: DANGER, font: "inherit", fontSize: 13, fontWeight: 800, color: "#fff", cursor: "pointer" }}>放弃</button>
        </div>
      )}
      <div className="m-scroll" style={{ padding: "0 16px 8px", display: "flex", flexDirection: "column", gap: 14 }}>
        {live ? (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "12px 14px", borderRadius: 12, background: "var(--color-surface)" }}>
              <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>用自然的语气朗读这句话</span>
              <span style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.55 }}>{REC_TEXT}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "6px 0 2px" }}>
              <span style={{ fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 30, fontVariantNumeric: "tabular-nums", color: recording ? DANGER : "var(--color-text)" }}>{clock(shown / 1000)}</span>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 3, height: 40, width: "100%" }}>
                {bars.map((h, i) => <span key={i} style={{ width: 3, flex: "none", borderRadius: 2, height: `${Math.round(h * 100)}%`, background: recording ? DANGER : clip ? (playing ? "var(--color-accent)" : "var(--color-neutral-500)") : "var(--color-neutral-300)" }} />)}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
                {clip && <button onClick={play} aria-label="试听录音" style={round(48)}><MIcon name={playing ? "pause" : "play"} size={18} /></button>}
                <button onClick={() => (recording ? stop() : void start())} aria-label={recording ? "停止" : clip ? "重录" : "开始录制"}
                  style={{ width: 76, height: 76, borderRadius: "50%", border: "4px solid var(--color-accent-200)", background: recording ? DANGER : "var(--color-accent)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", boxShadow: "var(--shadow-md)" }}>
                  <MIcon name={recording ? "stop" : "mic"} size={recording ? 26 : 30} w={recording ? 2 : 1.8} />
                </button>
                {clip && <span style={{ width: 48 }} />}
              </div>
              <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{recording ? "录制中… 再点一次停止" : clip ? `已录 ${clock(shown / 1000)} · 点按钮重录` : "点击开始录制 · 建议 8–15 秒，环境尽量安静"}</span>
            </div>
          </>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px", borderRadius: 12, background: "var(--color-surface)" }}>
            <span style={{ display: "flex", gap: 6, fontSize: 13, lineHeight: 1.5, color: "var(--color-neutral-800)" }}>
              <span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="info" size={14} /></span>
              当前连接不是 HTTPS，浏览器不允许网页直接录音。可以用手机自带的录音机录一段 8–15 秒清晰的人声，再选择这个录音文件。
            </span>
            <button className="btn btn-secondary" onClick={() => file.current?.click()} style={{ minHeight: 46, justifyContent: "center", fontSize: 15, gap: 6 }}><MIcon name="mic" size={14} />{clip ? "换一个录音文件" : "用系统录音 / 选择录音文件"}</button>
            {clip && (
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <button onClick={play} aria-label="试听录音" style={round(40)}><MIcon name={playing ? "pause" : "play"} size={16} /></button>
                <span style={{ flex: 1, minWidth: 0, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{clip.filename}</span>
              </div>
            )}
          </div>
        )}
        {clip && (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={label}>名称</span>
              <input className="m-field" aria-label="音色名称" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：房东 · 慵懒中年女声" style={{ minHeight: 46, padding: "0 12px" }} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={label}>音色描述 · 必填 · 会写进 H3 提示词</span>
              <textarea className="m-field" aria-label="音色描述" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="写清性别、年龄、音高、质感和说话习惯"
                style={{ minHeight: 84, padding: "10px 12px", lineHeight: 1.5, resize: "none", ...(desc.trim() ? {} : { borderColor: DANGER }) }} />
              {TAGS.map(([g, tags]) => (
                <div key={g} className="m-hscroll" style={{ alignItems: "center" }}>
                  <span style={{ flex: "none", width: 30, fontSize: 11, color: "var(--color-neutral-600)" }}>{g}</span>
                  {tags.map((t) => <button key={t} className="m-chip" aria-pressed={desc.includes(t)} onClick={() => setDesc(toggleTag(desc, t))} style={{ height: 34, padding: "0 12px", fontWeight: 600 }}>{t}</button>)}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {clip && (
        <div style={{ flex: "none", padding: "10px 16px 6px", borderTop: "1px solid var(--color-divider)" }}>
          <button className="btn btn-primary" onClick={() => void save()} disabled={!cleanName || !desc.trim() || saving} style={{ width: "100%", minHeight: 50, justifyContent: "center", fontSize: 16 }}>{saving ? "保存中…" : bind ? "保存并使用" : "保存音色"}</button>
          {(!cleanName || !desc.trim()) && <div style={{ paddingTop: 6, textAlign: "center", fontSize: 12, color: "var(--color-neutral-600)" }}>{!desc.trim() ? "写上音色描述后才能保存" : "填写名称后才能保存"}</div>}
        </div>
      )}
      <input ref={file} type="file" accept="audio/*" capture hidden onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) setClip({ blob: f, filename: f.name, ms: null, url: URL.createObjectURL(f), recorded: false });
      }} />
    </>
  );
}
```

- [ ] **Step 4: SheetHost**

Add `import { PickSheet } from "./PickSheet";`, `import { RecordSheet } from "./RecordSheet";` and `import { VoiceSheet } from "./VoiceSheet";`. Then, above `{/* sheets */}`:
```tsx
        {sheet.k === "pick" && <PickSheet segId={sheet.segId} slot={sheet.slot} />}
        {sheet.k === "voice" && <VoiceSheet segId={sheet.segId} resId={sheet.resId} />}
        {sheet.k === "record" && <RecordSheet key={`${sheet.packId}:${sheet.bind?.resId ?? ""}`} packId={sheet.packId} bind={sheet.bind} back={sheet.back} />}
```

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm typecheck && pnpm vitest run src/components/mobile`
Expected: no type errors; tests pass.
```bash
git add src/components/mobile/sheets
git commit -m "feat(mobile): material picker with 拍照, 选择音色, 录制音色 with the HTTP fallback

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: 资源包 list, 资源包 page, 上传, 素材预览

**Files:**
- Create: `src/components/mobile/PacksScreen.tsx`, `src/components/mobile/PackScreen.tsx`, `src/components/mobile/sheets/PackSheets.tsx`
- Modify: `src/app/mobile/packs/page.tsx`, `src/app/mobile/packs/[id]/page.tsx`, `src/components/mobile/sheets/SheetHost.tsx`

**Interfaces:**
- Consumes: `resourceUses`, `targetHref` (Task 8); `PATCH /api/resources/[id]` with `name` (Task 3); `deferDelete`, `armOr`, `returnTo` (Task 9); `pseudoBars`, `resampleBars` (`src/components/vm.ts`).
- Produces: `UploadSheet({ packId })`, `PreviewSheet({ resId, back? })`. The pack page reads `?type=` and `?res=` once, then drops the query.
- Ruling, packs: the design has no 新建资源包 and shows the pack's name and description as plain text. The phone adds a 「+」 on 资源包 and makes the name and description editable. Without that, a user with no packs could not upload anything on the phone.
- Ruling, 改动会让 n 个片段的改写稿过期: this note shows for 音色 only. Image descriptions are not part of what makes a rewrite stale (`rewriteInputs`), so the note would be wrong there.

- [ ] **Step 1: `src/components/mobile/PacksScreen.tsx`**

```tsx
"use client";
import type { Pack } from "@/lib/types";
import { api } from "../api";
import { MIcon } from "./MIcon";
import { useM } from "./shell";
import { Empty, PageTitle, ResThumb } from "./ui";

const TYPES = [["image", "图片"], ["video", "视频"], ["audio", "音频"], ["voice", "音色"]] as const;

/** 资源包 (design isPacks): a card per pack — four thumbnails, the description, counts per type. */
export function PacksScreen() {
  const m = useM();
  const { state } = m;
  const newPack = async () => {
    const out = await m.run(api.post<{ pack: Pack }>("/api/packs"));
    if (out) m.go(`/mobile/packs/${out.pack.id}`);
  };
  return (
    <>
      <PageTitle title="资源包" sub="图片、视频、音频与音色素材 · 可拍照上传、录制音色"
        right={<button className="btn btn-primary" onClick={() => void newPack()} aria-label="新建资源包" style={{ width: 44, height: 44, padding: 0, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center" }}><MIcon name="plus" size={20} /></button>} />
      <div className="m-scroll" style={{ padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        {state.packs.map((p) => {
          const res = state.resources.filter((r) => r.packId === p.id && !m.hidden.has(r.id));
          const counts = TYPES.map(([t, l]) => [l, res.filter((r) => r.type === t).length] as const).filter(([, n]) => n).map(([l, n]) => `${l} ${n}`).join(" · ") || "空";
          const mosaic = [...res.slice(0, 4), ...Array<null>(Math.max(0, 4 - res.length)).fill(null)];
          return (
            <button key={p.id} className="m-card" onClick={() => m.go(`/mobile/packs/${p.id}`)} style={{ display: "flex", alignItems: "center", gap: 12, padding: 12 }}>
              <div style={{ flex: "none", width: 72, height: 72, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 3, borderRadius: 9, overflow: "hidden" }}>
                {mosaic.map((r, i) => (r ? <ResThumb key={r.id} r={r} icon={13} /> : <span key={i} style={{ background: "var(--color-neutral-200)" }} />))}
              </div>
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontWeight: 800, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
                {p.description && <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--color-neutral-600)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{p.description}</span>}
                <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{counts}</span>
              </div>
              <span style={{ color: "var(--color-neutral-500)" }}><MIcon name="fwd" size={18} /></span>
            </button>
          );
        })}
        {!state.packs.length && <Empty text="还没有资源包，点右上角「+」新建" dashed />}
      </div>
    </>
  );
}
```

- [ ] **Step 2: `src/components/mobile/PackScreen.tsx`**

```tsx
"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { clock } from "@/lib/dims";
import type { ResourceType } from "@/lib/types";
import { api } from "../api";
import { MIcon, Spin } from "./MIcon";
import { useM } from "./shell";
import { Badge, DANGER, Missing, ResThumb, TopBar, TYPE_VIS, useDraft } from "./ui";

const FILTERS: ["all" | ResourceType, string][] = [["all", "全部"], ["image", "图片"], ["video", "视频"], ["audio", "音频"], ["voice", "音色"]];
const baseName = (n: string) => n.replace(/\.[^.]+$/, "");

/** 资源包 (design isPack): name and description, the videos using it, a type filter and the grid; 上传; the banner back to a segment. */
export function PackScreen() {
  const { id } = useParams<{ id: string }>();
  const m = useM();
  const { state } = m;
  const pack = state.packs.find((p) => p.id === id);
  const [filter, setFilter] = useState<"all" | ResourceType>("all");
  const name = useDraft(pack?.name ?? "", (v) => m.run(api.patch(`/api/packs/${id}`, { name: v.trim() || pack?.name || "资源包" })), null);
  const desc = useDraft(pack?.description ?? "", (v) => m.run(api.patch(`/api/packs/${id}`, { description: v.trim() })));
  // ?type=voice (from 选择音色 → 资源包) picks the filter; ?res= (a toast or 任务) opens that material. Read once.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("type");
    if (t === "image" || t === "video" || t === "audio" || t === "voice") setFilter(t);
    const res = q.get("res");
    if (q.toString()) window.history.replaceState(window.history.state, "", window.location.pathname);
    if (res) m.openSheet({ k: "preview", resId: res });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pack) return <Missing back="资源包" onBack={() => m.go("/mobile/packs")} text="资源包不存在或已删除" />;
  const all = state.resources.filter((r) => r.packId === pack.id && !m.hidden.has(r.id));
  const list = all.filter((r) => filter === "all" || r.type === filter);
  const videos = state.videos.filter((v) => v.packIds.includes(pack.id));
  const rt = m.returnTo;
  return (
    <>
      <TopBar back="资源包" onBack={() => m.go("/mobile/packs")}
        right={<button className="m-link" onClick={() => m.openSheet({ k: "upload", packId: pack.id })} style={{ display: "flex", alignItems: "center", gap: 6, height: 44, padding: "0 12px", fontSize: 15, fontWeight: 700 }}><MIcon name="upload" size={18} />上传</button>} />
      <div className="m-scroll" style={{ padding: "14px 16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <input className="m-field" aria-label="资源包名称" value={name.value} onChange={(e) => name.set(e.target.value)} onFocus={name.onFocus} onBlur={name.onBlur}
            style={{ width: "100%", marginLeft: -8, padding: "2px 8px", fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 24, lineHeight: 1.25, background: "transparent", borderColor: "transparent", borderRadius: 8 }} />
          <textarea className="m-field" aria-label="资源包说明" rows={1} value={desc.value} onChange={(e) => desc.set(e.target.value)} onFocus={desc.onFocus} onBlur={desc.onBlur} placeholder="写一句说明（可选）"
            style={{ width: "100%", marginLeft: -8, padding: "2px 8px", fontSize: 13, lineHeight: 1.5, color: "var(--color-neutral-700)", background: "transparent", borderColor: "transparent", resize: "none", fieldSizing: "content" } as React.CSSProperties} />
          <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{videos.length ? `关联视频 · ${videos.map((v) => v.name).join("、")}` : "暂未关联视频"}</span>
        </div>
        {rt && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 6px 6px 12px", borderRadius: 10, background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 13, lineHeight: 1.45 }}>
            <span style={{ flex: 1, minWidth: 0 }}>正在为 <b>{rt.segLabel}</b> 的 {rt.at} {rt.label} 选音色，录好或补好描述后返回选用。</span>
            <button onClick={() => { m.setReturnTo(null); m.go(`/mobile/v/${rt.videoId}/s/${rt.segId}?voice=${rt.resId}`); }} style={{ flex: "none", height: 36, padding: "0 12px", borderRadius: 8, border: 0, background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-accent-800)", cursor: "pointer" }}>返回片段</button>
            <button onClick={() => m.setReturnTo(null)} aria-label="不再提示" style={{ flex: "none", width: 36, height: 36, padding: 0, border: 0, background: "none", color: "var(--color-accent-800)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="x" size={13} w={2} /></button>
          </div>
        )}
        <div className="m-hscroll">
          {FILTERS.map(([k, l]) => (
            <button key={k} className="m-chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}<span style={{ fontWeight: 500, opacity: 0.7 }}>{k === "all" ? all.length : all.filter((r) => r.type === k).length}</span></button>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
          {list.map((r) => (
            <button key={r.id} onClick={() => r.status === "ready" && m.openSheet({ k: "preview", resId: r.id })} style={{ display: "flex", flexDirection: "column", gap: 4, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", minWidth: 0, cursor: "pointer" }}>
              <ResThumb r={r} icon={24} style={{ width: "100%", aspectRatio: "1", borderRadius: 10 }}>
                <Badge text={r.durationSec ? clock(r.durationSec) : TYPE_VIS[r.type].label} />
                {r.type === "voice" && !r.description.trim() && <span title="缺音色描述" style={{ position: "absolute", right: 5, top: 5, width: 9, height: 9, borderRadius: "50%", background: DANGER }} />}
                {r.status !== "ready" && <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, background: "color-mix(in srgb,var(--color-bg) 82%,transparent)", color: r.status === "failed" ? DANGER : "var(--color-accent-700)", fontSize: 11, fontWeight: 700 }}>{r.status === "failed" ? <><MIcon name="warn" size={16} />生成失败</> : <><Spin size={16} />生成中</>}</div>}
              </ResThumb>
              <span style={{ fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{baseName(r.name)}</span>
            </button>
          ))}
        </div>
        {!list.length && <div style={{ padding: "24px 0", textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>{all.length ? "没有这类素材" : "还没有素材，点右上角「上传」"}</div>}
      </div>
    </>
  );
}
```

- [ ] **Step 3: `src/components/mobile/sheets/PackSheets.tsx`**

```tsx
"use client";
import { useRef, useState } from "react";
import { clock } from "@/lib/dims";
import { SOURCE_LABEL } from "@/lib/labels";
import type { Resource } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { api } from "../../api";
import { pseudoBars, resampleBars } from "../../vm";
import { MIcon, Spin } from "../MIcon";
import { resourceUses, targetHref } from "../mvm";
import { useM, type Sheet } from "../shell";
import { DANGER, TYPE_VIS, useDraft } from "../ui";

const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
const label: React.CSSProperties = { fontSize: 12, fontWeight: 800, color: "var(--color-neutral-700)" };

/** 上传到「资源包」 (design up): 拍照, 从相册选择 (images and videos, several at once), 录制音色. */
export function UploadSheet({ packId }: { packId: string }) {
  const m = useM();
  const cam = useRef<HTMLInputElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const pack = m.state.packs.find((p) => p.id === packId);
  if (!pack) return null;
  const upload = async (files: File[]) => {
    if (!files.length) return;
    m.closeSheet();
    m.toast(`正在上传 ${files.length} 个文件…`);
    try {
      const uploads = [];
      for (const f of files) uploads.push(await api.upload(f));
      const { resources } = await api.post<{ resources: Resource[] }>(`/api/packs/${packId}/resources`, { uploads });
      await m.refresh();
      m.toast(`${resources.length} 个文件已上传到「${pack.name}」${resources.some((r) => r.type === "image") ? " · 可补写图片描述" : ""}`);
    } catch (e) {
      await m.refresh();
      m.toast((e as Error).message);
    }
  };
  const items = [
    { label: "拍照", sub: "用相机拍一张，直接存入资源包", icon: "camera", on: () => cam.current?.click() },
    { label: "从相册选择", sub: "图片或视频，可多选", icon: "image", on: () => album.current?.click() },
    { label: "录制音色", sub: "录一段参考音频，写上音色描述", icon: "mic", on: () => m.openSheet({ k: "record", packId }) },
  ];
  return (
    <>
      <div style={{ flex: "none", padding: "4px 16px 10px", display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontWeight: 800, fontSize: 19 }}>上传到「{pack.name}」</span>
        <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>图片和视频直接存入资源包；音色需写描述后保存</span>
      </div>
      <div style={{ flex: "none", margin: "0 16px 8px", display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)", overflow: "hidden" }}>
        {items.map((a, i) => (
          <button key={a.label} onClick={a.on} style={{ display: "flex", alignItems: "center", gap: 14, minHeight: 62, padding: "0 16px", border: 0, borderTop: i ? "1px solid var(--color-divider)" : 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
            <span style={{ flex: "none", width: 38, height: 38, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-700)" }}><MIcon name={a.icon} size={20} /></span>
            <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 1 }}><span style={{ fontSize: 16, fontWeight: 700 }}>{a.label}</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{a.sub}</span></span>
          </button>
        ))}
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void upload(f); }} />
      <input ref={album} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void upload(f); }} />
    </>
  );
}

/**
 * 素材预览 (design pv, closure 07): view or play it, rename, the image's description (AI 生成) or the 音色's (required;
 * changing it makes the rewrites that use it stale), where it is used, and 删除 (two taps, 撤销 for 4.5 s).
 */
export function PreviewSheet({ resId, back }: { resId: string; back?: Sheet }) {
  const m = useM();
  const { state } = m;
  const r = state.resources.find((x) => x.id === resId);
  const name = useDraft(r?.name ?? "", (v) => m.run(api.patch(`/api/resources/${resId}`, { name: v.trim() || r?.name || "未命名" })), null);
  const desc = useDraft(r?.description ?? "", (v) => m.run(api.patch(`/api/resources/${resId}`, { description: v.trim() })));
  const [describing, setDescribing] = useState(false);
  if (!r || m.hidden.has(r.id)) return null;
  const t = TYPE_VIS[r.type];
  const isA = r.type === "audio" || r.type === "voice";
  const src = fileUrl(r.file);
  const pack = state.packs.find((p) => p.id === r.packId);
  const uses = resourceUses(r.id, state.videos, state.segments, state.resources);
  const playing = m.player.playingId === r.id;
  const bars = resampleBars(r.meta.peaks?.length ? r.meta.peaks : pseudoBars(r.id, 36), 36);
  const size = r.meta.size ?? (r.width && r.height ? `${r.width}×${r.height}` : null);
  const kv: [string, string][] = [
    ["来源", SOURCE_LABEL[r.source]], [r.durationSec ? "时长" : "尺寸", r.durationSec ? clock(r.durationSec) : size ?? "—"], ["资源包", pack?.name ?? "—"],
    ...(r.meta.workflow ? [["工作流", r.meta.workflow] as [string, string]] : []), ...(r.meta.lang ? [["语言", r.meta.lang] as [string, string]] : []),
  ];
  const aiDesc = async () => {
    await desc.settled();
    setDescribing(true);
    await m.run(api.post(`/api/resources/${r.id}/describe`, { hint: "" }), "描述已生成，可继续修改");
    setDescribing(false);
  };
  const del = () => m.armOr(`delres:${r.id}`, () => {
    m.closeSheet();
    m.deferDelete({ id: r.id, url: `/api/resources/${r.id}`, text: `已删除「${baseName(r.name)}」${uses.length ? ` · ${uses.length} 个片段需重选` : ""}` });
  });
  const armed = m.arm === `delres:${r.id}`;
  const field: React.CSSProperties = { width: "100%", minHeight: 76, padding: "10px 12px", lineHeight: 1.5, resize: "none" };
  return (
    <>
      <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 8, padding: "4px 8px 8px 16px" }}>
        {back && <button onClick={() => m.openSheet(back)} className="m-link" style={{ flex: "none", height: 36, marginLeft: -10, padding: "0 6px 0 2px", display: "flex", alignItems: "center", fontSize: 14, fontWeight: 700 }}><MIcon name="back" size={20} />选择音色</button>}
        <span style={{ flex: "none", fontSize: 11, fontWeight: 800, padding: "2px 7px", borderRadius: 5, background: "var(--color-accent-100)", color: "var(--color-accent-800)" }}>{t.label}</span>
        <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
        <button onClick={m.closeSheet} aria-label="关闭" style={{ flex: "none", width: 44, height: 44, border: 0, background: "none", color: "var(--color-neutral-700)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="x" size={22} /></button>
      </div>
      <div className="m-scroll" style={{ padding: "0 16px 10px", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ position: "relative", aspectRatio: "16/9", borderRadius: 12, background: isA ? "var(--color-neutral-200)" : "#000", color: t.fg, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {r.type === "image" && src && <img src={src} alt={r.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />}
          {r.type === "video" && src && <video src={src} controls playsInline preload="metadata" style={{ width: "100%", height: "100%", objectFit: "contain" }} />}
          {isA && (
            <div style={{ display: "flex", alignItems: "center", gap: 12, width: "86%" }}>
              <button onClick={() => m.player.toggle(r.id, src)} aria-label="试听" style={{ flex: "none", width: 48, height: 48, borderRadius: "50%", border: 0, background: "var(--color-surface)", color: "var(--color-text)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "var(--shadow-sm)", cursor: "pointer" }}><MIcon name={playing ? "pause" : "play"} size={20} /></button>
              <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 2, height: 64, overflow: "hidden" }}>
                {bars.map((h, i) => <span key={i} style={{ flex: 1, borderRadius: 1, height: `${Math.round(22 + h * 70)}%`, background: playing && i / bars.length <= m.player.progress ? "var(--color-accent)" : "var(--color-neutral-500)" }} />)}
              </div>
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={label}>名称</span>
          <input className="m-field" aria-label="素材名称" value={name.value} onChange={(e) => name.set(e.target.value)} onFocus={name.onFocus} onBlur={name.onBlur} style={{ minHeight: 44, padding: "0 12px" }} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: "10px 14px" }}>
          {kv.map(([k, v]) => <div key={k} style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{k}</span><span style={{ fontSize: 14, wordBreak: "break-word" }}>{v}</span></div>)}
        </div>
        {r.type === "image" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ ...label, flex: 1 }}>图片描述 · 作为引用主体时保持外观一致</span>
              <button onClick={() => void aiDesc()} disabled={describing} style={{ flex: "none", height: 32, padding: "0 10px", borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)", font: "inherit", fontSize: 12, fontWeight: 700, color: "var(--color-accent-700)", display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}><MIcon name="sparkle" size={14} />AI 生成</button>
            </div>
            <div style={{ position: "relative" }}>
              <textarea className="m-field" aria-label="图片描述" value={desc.value} onChange={(e) => desc.set(e.target.value)} onFocus={desc.onFocus} onBlur={desc.onBlur} placeholder="身份保留要点：轮廓、比例、配色、标志特征…" style={field} />
              {describing && <div style={{ position: "absolute", inset: 0, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb,var(--color-surface) 82%,transparent)", fontSize: 13, fontWeight: 600, color: "var(--color-accent-700)" }}><Spin size={16} />识图中…</div>}
            </div>
          </div>
        )}
        {r.type === "voice" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={label}>音色描述 · 写进 H3 提示词</span>
            <textarea className="m-field" aria-label="音色描述" value={desc.value} onChange={(e) => desc.set(e.target.value)} onFocus={desc.onFocus} onBlur={desc.onBlur} placeholder="写清性别、年龄、音高、质感和说话习惯"
              style={{ ...field, minHeight: 84, ...(desc.value.trim() ? {} : { borderColor: DANGER }) }} />
            {!desc.value.trim() && <span style={{ display: "flex", gap: 4, fontSize: 12, lineHeight: 1.5, color: DANGER }}><span style={{ flex: "none", marginTop: 2, display: "flex" }}><MIcon name="warn" size={13} /></span>描述为空。只靠参考音频时贴近度会下降。</span>}
            {uses.length > 0 && <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>改动会让 {uses.length} 个使用它的片段的改写稿标记为过期。</span>}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={label}>{r.type === "voice" ? "使用这个音色的片段" : "被引用于"}</span>
          {uses.map((u) => (
            <button key={`${u.segId}:${u.how}`} onClick={() => m.go(targetHref({ k: "seg", videoId: u.videoId, segId: u.segId }))} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 48, padding: "0 12px", borderRadius: 10, border: 0, background: "var(--color-surface)", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
              <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}><span style={{ fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{u.title}</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{u.how}</span></span>
              <span style={{ color: "var(--color-neutral-500)" }}><MIcon name="fwd" size={18} /></span>
            </button>
          ))}
          {!uses.length && <span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>尚未被任何片段引用</span>}
        </div>
        <button onClick={del} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 46, borderRadius: 10, border: `1px solid color-mix(in srgb,${DANGER} 40%,transparent)`, background: "none", font: "inherit", fontSize: 14, fontWeight: 700, color: DANGER, cursor: "pointer" }}>
          <MIcon name="trash" size={16} />{armed ? (uses.length ? `被 ${uses.length} 个片段使用 · 再点一次删除` : "再点一次确认删除") : "删除素材"}
        </button>
      </div>
    </>
  );
}
```

- [ ] **Step 4: Pages and sheets**

`src/app/mobile/packs/page.tsx`:
```tsx
import { PacksScreen } from "@/components/mobile/PacksScreen";

export default function Page() {
  return <PacksScreen />;
}
```
`src/app/mobile/packs/[id]/page.tsx`:
```tsx
import { PackScreen } from "@/components/mobile/PackScreen";

export default function Page() {
  return <PackScreen />;
}
```
SheetHost: add `import { PreviewSheet, UploadSheet } from "./PackSheets";` and above `{/* sheets */}`:
```tsx
        {sheet.k === "upload" && <UploadSheet packId={sheet.packId} />}
        {sheet.k === "preview" && <PreviewSheet key={sheet.resId} resId={sheet.resId} back={sheet.back} />}
```

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm typecheck && pnpm vitest run src/components/mobile`
Expected: no type errors; tests pass. (`fieldSizing` is cast through `React.CSSProperties` because older csstype lacks it.)
```bash
git add src/components/mobile/PacksScreen.tsx src/components/mobile/PackScreen.tsx src/components/mobile/sheets src/app/mobile/packs
git commit -m "feat(mobile): 资源包 list and page, 上传 (拍照 / 相册 / 录制), 素材预览 with rename and 删除 (撤销)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: 任务, 我的, 申请额度

**Files:**
- Create: `src/components/mobile/TasksScreen.tsx`, `src/components/mobile/MeScreen.tsx`, `src/components/mobile/sheets/QuotaSheet.tsx`
- Modify: `src/app/mobile/tasks/page.tsx`, `src/app/mobile/me/page.tsx`, `src/components/mobile/sheets/SheetHost.tsx`

**Interfaces:**
- Consumes:
  - from Task 8: `taskRows`, `historyRows`, `targetHref`;
  - from Task 11: `useGenerate().generate` (重试);
  - from Task 4: `POST /api/quota-requests` and `AppState.quotaRequest`;
  - from Task 7: `switchUi`;
  - from Task 9: `m.quota`.
- Produces: `QuotaSheet()`.
- Ruling, 重试 from 任务: it runs the same generate flow as the segment page, so an outdated rewrite or a memory risk still asks. A blocked or failed submit shows its reason as a toast. The design instead opened the segment, but the flow already explains what is wrong.
- Ruling, exports in progress have no 终止 on the phone, because the server has no export-cancel endpoint.

- [ ] **Step 1: `src/components/mobile/TasksScreen.tsx`**

```tsx
"use client";
import { downloadUrl } from "@/lib/urls";
import { api } from "../api";
import { useGenerate } from "./generate";
import { MIcon } from "./MIcon";
import { historyRows, targetHref, taskRows, type HistRow } from "./mvm";
import { useM } from "./shell";
import { DANGER, Empty, PageTitle } from "./ui";

const group: React.CSSProperties = { fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" };
const ellipsis: React.CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };

/** 任务 (design isTasks): 进行中 in ComfyUI's order with 终止 (two taps), then 最近 with 重试 / 查看 / 下载. */
export function TasksScreen() {
  const m = useM();
  const gen = useGenerate();
  const tasks = taskRows(m.state);
  const hist = historyRows(m.state);
  const cancel = (jobId: string) => m.armOr(`cx:${jobId}`, () => void m.run(api.post("/api/queue/cancel", { jobId }), "已终止 · 预占的额度已释放"));
  const act = (h: HistRow) => {
    const a = h.act;
    if (!a) return;
    if (a.k === "download") window.location.href = downloadUrl(a.file, a.name);
    else if (a.k === "retry") void gen.generate(a.segId);
    else m.go(targetHref(a.to));
  };
  return (
    <>
      <PageTitle title="任务" sub="ComfyUI 按顺序执行 · 生成中的秒数会先占用额度" />
      <div className="m-scroll" style={{ padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={group}>进行中 · {tasks.length}</span>
        {tasks.map((t) => {
          const armed = m.arm === `cx:${t.jobId}`;
          return (
            <div key={t.key} style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 12px 12px 14px", borderRadius: 12, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ flex: "none", width: 36, height: 36, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-700)" }}><MIcon name={t.icon} size={18} /></span>
                <button onClick={() => t.to && m.go(targetHref(t.to))} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: t.to ? "pointer" : "default" }}>
                  <span style={{ fontSize: 15, fontWeight: 700, ...ellipsis }}>{t.title}</span>
                  <span style={{ fontSize: 12, color: "var(--color-neutral-600)", ...ellipsis }}>{t.sub}</span>
                </button>
                {t.jobId && (
                  <button onClick={() => cancel(t.jobId!)} style={{ flex: "none", height: 40, padding: "0 12px", borderRadius: 9, border: "1px solid var(--color-divider)", background: "var(--color-surface)", font: "inherit", fontSize: 13, fontWeight: 700, color: armed ? DANGER : "var(--color-neutral-800)", display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                    <MIcon name="stop" size={13} />{armed ? "确认终止" : "终止"}
                  </button>
                )}
              </div>
              {t.head && (
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ flex: 1, height: 5, borderRadius: 3, background: "var(--color-accent-200)", position: "relative", overflow: "hidden" }}><span style={{ position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 3, width: `${t.progress}%`, background: "var(--color-accent)" }} /></span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-accent-700)", minWidth: 34, textAlign: "right" }}>{t.progress}%</span>
                </div>
              )}
              {t.wait && <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{t.wait}</span>}
            </div>
          );
        })}
        {!tasks.length && <Empty text="没有进行中的任务" dashed />}
        <span style={{ ...group, marginTop: 10 }}>最近</span>
        <div style={{ display: "flex", flexDirection: "column", borderRadius: 12, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)", overflow: "hidden" }}>
          {hist.map((h, i) => (
            <div key={h.key} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 60, padding: "8px 12px 8px 14px", borderTop: i ? "1px solid var(--color-divider)" : 0 }}>
              <span style={{ flex: "none", width: 8, height: 8, borderRadius: "50%", background: h.failed ? DANGER : "var(--color-accent)" }} />
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 14, fontWeight: 700, ...ellipsis }}>{h.title}</span>
                <span style={{ fontSize: 12, color: h.failed ? DANGER : "var(--color-neutral-600)", ...ellipsis }}>{h.sub}</span>
              </div>
              <span style={{ flex: "none", fontSize: 11, color: "var(--color-neutral-600)" }}>{h.time}</span>
              {h.act && <button onClick={() => act(h)} style={{ flex: "none", height: 36, padding: "0 10px", borderRadius: 8, border: 0, background: "var(--color-accent-100)", font: "inherit", fontSize: 13, fontWeight: 800, color: "var(--color-accent-800)", cursor: "pointer" }}>{h.actLabel}</button>}
            </div>
          ))}
          {!hist.length && <div style={{ padding: 18, textAlign: "center", fontSize: 13, color: "var(--color-neutral-600)" }}>最近 3 天没有结束的任务</div>}
        </div>
      </div>
    </>
  );
}
```

- [ ] **Step 2: `src/components/mobile/MeScreen.tsx`**

```tsx
"use client";
import { switchUi } from "@/lib/ui-mode";
import { MIcon } from "./MIcon";
import { useM } from "./shell";
import { DANGER, PageTitle, Switch } from "./ui";

const card: React.CSSProperties = { display: "flex", flexDirection: "column", borderRadius: 14, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)", overflow: "hidden" };
const rowBtn: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "0 14px", border: 0, borderTop: "1px solid var(--color-divider)", background: "none", font: "inherit", fontSize: 15, color: "inherit", textAlign: "left", cursor: "pointer" };
const WEEK = 7 * 86_400_000;

/** 我的 (design isMe): account, this month's quota (used / held by generating / left), 申请额度 and its answer, settings. */
export function MeScreen() {
  const m = useM();
  const { state, quota: q } = m;
  const me = state.me!;
  const req = state.quotaRequest;
  const pct = (n: number, of: number) => `${of ? Math.min(100, (n / of) * 100) : 100}%`;
  const imgLeft = Math.max(0, me.quotaImages - state.usage.images);
  const answered = req && req.status !== "pending" && Date.now() - (req.decidedAt ?? 0) < WEEK
    ? req.status === "approved" ? `管理员已批准 · 视频额度调整为 ${req.granted} 秒` : "上次的额度申请未通过"
    : null;
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.replace("/login");
  };
  return (
    <>
      <PageTitle title="我的" />
      <div className="m-scroll" style={{ padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ ...card, flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}>
          <span style={{ flex: "none", width: 52, height: 52, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 20, fontWeight: 800 }}>{me.name.slice(0, 1) || "?"}</span>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontWeight: 800, fontSize: 18 }}>{me.name}</span>
              <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 5, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)" }}>{me.role === "admin" ? "管理员" : "普通用户"}</span>
            </div>
            <span style={{ fontSize: 13, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{me.email}</span>
          </div>
        </div>
        <div style={{ ...card, gap: 14, padding: 14 }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" }}>本月额度 · {new Date().getMonth() + 1} 月</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}><span style={{ flex: 1, fontSize: 15 }}>视频</span><span style={{ fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 22 }}>{q.used}</span><span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>/ {q.quota} 秒</span></div>
            <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", background: "var(--color-neutral-200)" }}>
              <span style={{ width: pct(q.used, q.quota), background: "var(--color-accent)" }} />
              <span style={{ width: pct(q.reserved, q.quota), background: "repeating-linear-gradient(135deg,var(--color-accent-400) 0 4px,var(--color-accent-200) 4px 8px)" }} />
            </div>
            <span style={{ fontSize: 12, color: q.remaining < 30 ? DANGER : "var(--color-neutral-600)" }}>剩余 {q.remaining} 秒{q.reserved ? `（另有 ${q.reserved} 秒被生成中的片段占用）` : ""}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}><span style={{ flex: 1, fontSize: 15 }}>图片</span><span style={{ fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 22 }}>{state.usage.images}</span><span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>/ {me.quotaImages} 张</span></div>
            <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", background: "var(--color-neutral-200)" }}><span style={{ width: pct(state.usage.images, me.quotaImages), background: "var(--color-accent)" }} /></div>
            <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>剩余 {imgLeft} 张</span>
          </div>
          {answered && <span style={{ fontSize: 12, fontWeight: 700, color: req!.status === "approved" ? "var(--color-accent-800)" : "var(--color-neutral-700)" }}>{answered}</span>}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ flex: 1, fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>额度每月 1 日重置。</span>
            {req?.status === "pending"
              ? <span style={{ fontSize: 12, fontWeight: 700, padding: "6px 10px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)" }}>已申请 · 等待管理员处理</span>
              : <button className="btn btn-secondary" onClick={() => m.openSheet({ k: "quota" })} style={{ minHeight: 40, fontSize: 13, padding: "0 14px" }}>申请增加额度</button>}
          </div>
        </div>
        <div style={card}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "0 12px 0 14px" }}>
            <span style={{ color: "var(--color-neutral-700)" }}><MIcon name="moon" size={20} /></span><span style={{ flex: 1, fontSize: 15 }}>深色模式</span>
            <Switch on={m.dark} onClick={() => m.setDark(!m.dark)} label="深色模式" />
          </div>
          <button onClick={() => switchUi("desktop")} style={rowBtn}><span style={{ color: "var(--color-neutral-700)" }}><MIcon name="film" size={20} /></span><span style={{ flex: 1 }}>电脑版</span><MIcon name="fwd" size={18} /></button>
          <button onClick={() => { window.location.href = "/password"; }} style={rowBtn}><span style={{ color: "var(--color-neutral-700)" }}><MIcon name="user" size={20} /></span><span style={{ flex: 1 }}>修改密码</span><MIcon name="fwd" size={18} /></button>
          <button onClick={() => void logout()} style={{ ...rowBtn, color: DANGER }}><MIcon name="logout" size={20} />退出登录</button>
        </div>
        <span style={{ fontSize: 12, lineHeight: 1.6, color: "var(--color-neutral-600)", padding: "0 4px" }}>后处理超分、视频输出参数、工作流与工具（FaceSwap）请在电脑端使用。</span>
      </div>
    </>
  );
}
```

- [ ] **Step 3: `src/components/mobile/sheets/QuotaSheet.tsx`**

```tsx
"use client";
import { useState } from "react";
import { api } from "../../api";
import { useM } from "../shell";
import { SheetHead } from "../ui";

/** 申请增加视频额度 (closure 08): an optional note for the admin; one pending request at a time. */
export function QuotaSheet() {
  const m = useM();
  const q = m.quota;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const out = await m.run(api.post("/api/quota-requests", { note: note.trim() || undefined }), "已向管理员申请增加视频额度");
    setBusy(false);
    if (out) m.closeSheet();
  };
  return (
    <>
      <SheetHead title="申请增加视频额度" sub={`本月已用 ${q.used} / ${q.quota} 秒${q.reserved ? ` · 生成中预占 ${q.reserved} 秒` : ""} · 剩余 ${q.remaining} 秒`} onClose={m.closeSheet} />
      <div style={{ flex: "none", padding: "0 16px 8px", display: "flex", flexDirection: "column", gap: 10 }}>
        <textarea className="m-field" aria-label="申请说明" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="说明一下用途（可选），例如：预告片还差 3 个片段"
          style={{ width: "100%", minHeight: 84, padding: "10px 12px", lineHeight: 1.5, resize: "none" }} />
        <button className="btn btn-primary" onClick={() => void send()} disabled={busy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16 }}>提交申请</button>
        <span style={{ fontSize: 12, lineHeight: 1.5, textAlign: "center", color: "var(--color-neutral-600)" }}>管理员批准后额度立即生效；处理结果在「我的」里可以看到。</span>
      </div>
    </>
  );
}
```

- [ ] **Step 4: Pages and sheets**

`src/app/mobile/tasks/page.tsx`:
```tsx
import { TasksScreen } from "@/components/mobile/TasksScreen";

export default function Page() {
  return <TasksScreen />;
}
```
`src/app/mobile/me/page.tsx`:
```tsx
import { MeScreen } from "@/components/mobile/MeScreen";

export default function Page() {
  return <MeScreen />;
}
```
SheetHost: add `import { QuotaSheet } from "./QuotaSheet";` and replace `{/* sheets */}` with:
```tsx
        {sheet.k === "quota" && <QuotaSheet />}
```

- [ ] **Step 5: Whole suite, typecheck, build, commit**

Run: `pnpm test 2>&1 | tail -15 && pnpm typecheck && pnpm build 2>&1 | tail -20`
Expected: every test file passes, no type errors, the build succeeds and lists the seven /mobile routes.
```bash
git add src/components/mobile src/app/mobile
git commit -m "feat(mobile): 任务 (终止, 重试 / 查看 / 下载), 我的 (额度, 申请, 深色, 电脑版), 申请额度

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 15: End-to-end on a throwaway instance, light and dark screenshots

**Files:**
- Create: `scripts/mobile-e2e.mjs`

**Interfaces:**
- Consumes: everything above, through HTTP and a real browser.
- Produces: a pass/fail line per check and PNGs in the given directory. The scratchpad directory is `/private/tmp/claude-501/-Users-chenminghua-ws-h3-video/4d210f85-a9e3-4629-aa36-7c32e685d88e/scratchpad/mobile-e2e`.

**Safety:**
- The instance runs with `COMFY_URL=http://127.0.0.1:9` (a closed port) and `H3V_DISABLE_TRACKER=1`. The default ComfyUI is the real `http://100.64.0.16:8288` on the shared GPU, and nothing in this run may reach it.
- The data dir is a fresh temp dir, removed at exit.
- Media are synthetic (ffmpeg `testsrc` / `sine`).
- If the user's `next dev` is running on 3100, it can stay; this uses 3197 and the production build. Say so if it had to be stopped.

- [ ] **Step 1: Write `scripts/mobile-e2e.mjs`**

```js
#!/usr/bin/env node
/**
 * 员工移动端 end-to-end (2026-10-26). Starts a throwaway `next start` on 127.0.0.1:3197 with a fresh data dir — ComfyUI
 * pointed at a closed port and the tracker off, so nothing reaches the shared GPU — seeds two accounts and content
 * through the API (plus a running job and some history written straight into SQLite), then drives headless Chrome as
 * a 390×844 iPhone: walks the phone flows, checks the results through the API, and screenshots the pages in light and
 * dark.   pnpm build && node scripts/mobile-e2e.mjs <screenshot dir>
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
  fs.rmSync(data, { recursive: true, force: true });
  fs.rmSync(profile, { recursive: true, force: true });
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
db.close();

// ── headless Chrome over CDP ──
kids.push(spawn(CHROME, ["--headless=new", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--host-resolver-rules=MAP mobile.test 127.0.0.1", "about:blank"], { stdio: "ignore" }));
let wsUrl = null;
for (let i = 0; !wsUrl; i++) {
  try { wsUrl = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null; } catch { /* starting */ }
  if (!wsUrl) { if (i > 80) throw new Error("chrome did not start"); await sleep(250); }
}
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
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
/** A real (trusted) tap on the first visible control whose aria-label or text is `label` (else contains it). */
async function tap(label, exact = false) {
  const at = await js(`(() => {
    const want = ${JSON.stringify(label)};
    const els = [...document.querySelectorAll("button,[role=button],[role=switch],[role=checkbox],a,input,textarea")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height; });
    const name = (e) => e.getAttribute("aria-label") ?? e.textContent.trim();
    const el = els.findLast((e) => name(e) === want || e.textContent.trim() === want) ?? (${exact} ? null : els.findLast((e) => name(e).includes(want)));
    if (!el) return null;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!at) throw new Error(`nothing to tap: 「${label}」`);
  for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
  await sleep(450);
}
/** Replaces the text of the field labelled `label`, typing it (trusted input events). */
async function type(label, text) {
  await tap(label, true);
  await js("document.activeElement.select?.()");
  await cdp("Input.insertText", { text });
  await sleep(250);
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

await open(`${BASE}/mobile/v/${video.id}`);
await shot("light-03-video");
await tap("导出");
await shot("light-04-export-sheet");
check("导出拼接 lists the finished take and skips the rest", (await has("开始导出 · 0:05")) && (await has("未完成 · 跳过")) && (await has("生成中 · 跳过")));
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
await tap("录制新音色");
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
await tap("上传");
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
await tap("上传");
await tap("录制音色");
check("over plain HTTP 录制音色 offers the system recorder", (await has("当前连接不是 HTTPS")) && (await has("用系统录音 / 选择录音文件")) && !(await js(`!!document.querySelector('[aria-label="开始录制"]')`)));
await shot("light-26-record-http-fallback");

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

console.log(`\n${failures.length ? `${failures.length} failed: ${failures.join("；")}` : "all checks passed"} · screenshots in ${OUT}`);
process.exit(failures.length ? 1 : 0);
```

- [ ] **Step 2: Build and run it**

Run: `pnpm build 2>&1 | tail -5 && node scripts/mobile-e2e.mjs /private/tmp/claude-501/-Users-chenminghua-ws-h3-video/4d210f85-a9e3-4629-aa36-7c32e685d88e/scratchpad/mobile-e2e`
Expected: every line starts with ✓, and the last line is `all checks passed · screenshots in …`.
- If a check fails, find the cause with superpowers:systematic-debugging. Any fix in `src/` comes with a test where one can exist (`mvm.ts`, routes); a pure layout fix is shown by the screenshot.
- Re-run until it passes.

- [ ] **Step 3: Look at the screenshots**

Read every `light-*.png`, `dark-*.png` and `desktop-*.png` (Read tool), comparing them with the design's screens. Check for:
- text that overflows or is cut off at 390 px;
- missing safe-area padding, and the tab bar overlapping content;
- unreadable colours in dark mode;
- whether the desktop workbench and 后台 look as they did before (desktop palette, Barlow).

Fix what is wrong, re-run Step 2, and look again.

- [ ] **Step 4: Run the whole suite and commit**

Run: `pnpm test 2>&1 | tail -8 && pnpm typecheck`
Expected: all test files pass; no type errors.
```bash
git add scripts/mobile-e2e.mjs
git commit -m "test(mobile): end-to-end on a throwaway instance — flows, API checks, light and dark screenshots

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(Add any `src/` fixes from Steps 2–3 in their own commits, each with its test where one applies.)
