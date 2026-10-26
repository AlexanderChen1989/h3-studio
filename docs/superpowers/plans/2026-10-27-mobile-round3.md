# Mobile Round 3 — Desktop Features on the Phone — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring 输出设置, 导出 (勾选 / 排序 / 转场 / 取消), 历史版本, SeedVR2 后处理, AI 生图, AI 设计音色, 上传音色, 资源包工具 / 多选 / 来源筛选 / 删除, FaceSwap, 改写模型与复制指令, 默认设置 and 管理员配置 to `/mobile`, as the 2026-10-27 design shows them.

**Architecture:** Same Next.js app, same `/api`; the phone UI lives in `src/components/mobile/`. New pure derivations go into two new files (`video-vm.ts` for output / export / post / takes, `tools-vm.ts` for image / voice / FaceSwap / packs) with vitest tests; the shell gains the new sheet kinds, tab memory, generalised 撤销 deletes and upload placeholders. Five small server changes: export cancel, `queue/cancel {mine}`, `record` / `camera` sources, a generation-parameter signature on takes, picture descriptions in the rewrite inputs.

**Tech Stack:** Next.js 16.3.8 App Router, React 19, drizzle 0.45 + better-sqlite3 (drizzle-kit 0.31 for the migration), zod 4, vitest (node env), headless Chrome over CDP for the E2E.

**Spec:** `docs/superpowers/specs/2026-10-27-mobile-round3-design.md`. Design: `design/mobile.dc.html` (cited as "design L<n>") and `design/mobile-canvas.dc.html`.

**Plan form:** the executor is the plan's author in the same session (inline execution). Server and pure-logic steps carry their test code; UI steps give the component's contract (props, sheet kind, API calls with bodies, every text, every state) and the design lines to follow, instead of repeating ~3000 lines of TSX. UI is verified by typecheck, the E2E (Task 18) and screenshots.

## Global Constraints

- No push, no deploy without the user's word. Commit on `feat/mobile`; never stage `next.config.ts` (holds the user's tunnel host, uncommitted), `data/` or `.env.local`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Test instances: `COMFY_URL=http://127.0.0.1:9 H3V_DISABLE_TRACKER=1`, a throwaway `H3V_DATA_DIR` in the scratchpad; stop the user's 3100 dev server for the E2E and restart it afterwards (it serves their tunnel); say so in the report.
- 8188 / 8288 share one GPU: this plan sends nothing to ComfyUI. If a real-GPU check is ever needed, ask first (offer 8188's queue first) and free 8288 after.
- Mobile styles stay under `[data-mtheme]`; text on the accent uses `var(--color-surface)`.
- Desktop behaviour changes only where the spec says (rewrite descs, sources, export cancel, `mine`, takes' `paramSig` stored but not shown).
- Every visible string is Chinese and taken from the design unless the spec §2 says otherwise.

## Review Focus

1. **Batch actions vs. quota and blockers** (按当前设置重新生成, 后处理 several segments, AI 生图 count): a reasonable user expects a clear refusal before anything is queued when the total exceeds what is left, and skipped segments counted in the toast — not half a batch queued then an error.
2. **撤销 for pack delete and batch delete**: the items vanish at once and come back on 撤销; leaving the page (pagehide) still sends the delete; a pack's page that was open shows "资源包不存在或已删除" only after the delete lands.
3. **Admin config editing on a phone**: text fields (ComfyUI 地址, model key) must not save on every keystroke nor be overwritten by the 5 s poll while typed; a switch flips immediately; editing "模板" never touches a user's config.
4. **Old data without the new fields**: takes without `paramSig` are never "已修改"; rewrites without `descs` never go stale on 图片描述; resources with old sources filter as before.
5. **Sheets opened from sheets**: every sub-sheet opened from 选择音色 (录制 / 上传 / AI 设计 / 补写描述) returns to it on ✕, backdrop and the back gesture; an unsaved recording still asks first.

---

### Task 1: Cancel an export (server)

**Files:**
- Modify: `src/lib/export.ts` (keep the child per run; `cancelExport`)
- Create: `src/app/api/exports/[id]/cancel/route.ts`
- Modify: `src/lib/repo/exports.ts` only if a getter is missing (`getExport` exists)
- Test: `src/lib/export.test.ts` (new describe), `src/app/api/ownership.test.ts` style for 404

**Interfaces:**
- Produces: `cancelExport(id: string): void` (throws `UserError` 404 unknown / not visible, 409 not running); route `POST /api/exports/:id/cancel` → `{ ok: true }`.

- [ ] **Step 1: Write the failing tests** (append to `src/lib/export.test.ts`)

```ts
describe("cancelExport (mobile round 3)", () => {
  it("stops a running export: failed 已取消, no file left", async () => {
    // Long enough to still be running when cancelled.
    const a = makeVideo(path.join(dir(), "long.mp4"), { seconds: 6 });
    const { video, segs } = seedDoneSegments([a, a, a]); // helper below
    const run = await startExport(video.id, segs.map((s) => s.id), "fade");
    cancelExport(run.id);
    const after = repo.getExport(run.id)!;
    expect(after).toMatchObject({ status: "failed", error: "已取消" });
    await vi.waitFor(() => expect(fs.existsSync(dataPath(run.file!))).toBe(false), { timeout: 5000 });
    // The killed ffmpeg's close must not overwrite the cancelled state.
    await new Promise((r) => setTimeout(r, 300));
    expect(repo.getExport(run.id)!.status).toBe("failed");
  });
  it("refuses an export that already ended (409) and an unknown one (404)", async () => {
    const { video, segs } = seedDoneSegments([makeVideo(path.join(dir(), "s.mp4"), { seconds: 1 })]);
    const run = await startExport(video.id, segs.map((s) => s.id), "none");
    await vi.waitFor(() => expect(repo.getExport(run.id)!.status).toBe("done"), { timeout: 10000 });
    expect(() => cancelExport(run.id)).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => cancelExport("ex_nope")).toThrow(expect.objectContaining({ status: 404 }));
  });
});
```

`seedDoneSegments(files)` is a local helper built from the existing `startExport` test setup (create video, segments with `status: "done"`, `outputFile` copied into the data dir, `genDims`/`genSig` matching the video) — reuse whatever the first `startExport` test already does, extracted into a function.

- [ ] **Step 2: Run** `pnpm vitest run src/lib/export.test.ts -t cancelExport` — Expected: FAIL (`cancelExport` not exported).
- [ ] **Step 3: Implement**
  - Module map `const children = new Map<string, ChildProcessWithoutNullStreams>()` (on `globalThis` like the tracker's state so HMR keeps it); `follow()` stores the child and deletes it on `close` / `error`.
  - `cancelExport(id)`: `const e = repo.getExport(id)`; not found or the video not `repo.getVideo(e.videoId)` (visibility) → `UserError("导出不存在", 404)`; `e.status !== "running"` → `UserError("导出已结束", 409)`; `repo.updateExport(id, { status: "failed", error: "已取消" })` first (the existing `close` guard then returns), `children.get(id)?.kill("SIGKILL")`, `removeFiles([e.file])`.
  - Route: `export const POST = route(async (_req, ctx) => { cancelExport((await ctx.params).id); return json({ ok: true }); });`
- [ ] **Step 4: Run** the two tests — Expected: PASS; then `pnpm test` — all green.
- [ ] **Step 5: Commit** `feat(export): cancel a running export (mobile round 3)`.

### Task 2: 全部终止 only my jobs (server)

**Files:** Modify `src/app/api/queue/cancel/route.ts`, `src/lib/comfy/tracker.ts` (`cancelAll(client?, ownerId?)`). Test: `src/app/api/api.test.ts` or a new `src/app/api/queue-cancel.test.ts`.

**Interfaces:** Produces `POST /api/queue/cancel { all: true, mine: true }` → cancels active jobs with `ownerId === me.id` only.

- [ ] **Step 1: Failing test** — new `src/app/api/queue-cancel.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import * as repo from "@/lib/repo";
import { useTempDataDir } from "@/test/env";
import { adminScopeAllCookie, call, userCookie } from "@/test/routes";
import * as cancel from "./queue/cancel/route";

useTempDataDir();
const job = (id: string, ownerId: string) => repo.createJob({ id, comfyUrl: "http://127.0.0.1:9", kind: "image", targetId: `r_${id}`, promptId: `p_${id}`, status: "queued", samplerNode: null, workflowName: "t", label: id, whereLabel: "", remoteInputs: [], meta: {}, ownerId });

describe("全部终止 · mine (mobile round 3)", () => {
  it("cancels only the caller's jobs, even for an admin viewing 全部", async () => {
    const su = userCookie("su@x.cn"), admin = adminScopeAllCookie();
    job("j1", su.user.id); job("j2", admin.user.id);
    expect((await call(cancel.POST, { body: { all: true, mine: true }, cookie: admin.cookie })).status).toBe(200);
    expect(repo.getJob("j2")!.status).toBe("cancelled");
    expect(repo.getJob("j1")!.status).toBe("queued");
  });
});
```

If `adminScopeAllCookie` / the `createJob` owner field differ in `src/test/routes.ts` / repo, adapt to the existing helpers (read them first; the assertion is what matters).

- [ ] **Step 2: Run** — Expected: FAIL (j1 cancelled too, or 400 on `mine`).
- [ ] **Step 3: Implement** — schema `z.object({ jobId: z.string().optional(), all: z.boolean().optional(), mine: z.boolean().optional() })`; `if (b.all) await cancelAll(undefined, b.mine ? currentUserId() : undefined)`; in `cancelAll` filter `repo.inScope(j.ownerId) && (!ownerId || j.ownerId === ownerId)`. Use the existing auth-context accessor for the current user (whatever `route()` exposes, e.g. `currentUser()` in `@/lib/auth/context`).
- [ ] **Step 4: Run** test + `pnpm test` — green.
- [ ] **Step 5: Commit** `feat(queue): 全部终止 can be limited to my own jobs`.

### Task 3: 手机录制 / 手机拍摄 sources (server)

**Files:** Modify `src/lib/types.ts` (`ResourceSource`), `src/lib/db/schema.ts` (enum list — text column, no SQL migration), `src/lib/labels.ts` (`SOURCE_LABEL`), `src/lib/ops.ts` (`commitUploads` per-upload `source`, `createVoiceFromUpload` `source`), `src/app/api/packs/[id]/resources/route.ts`, `src/app/api/packs/[id]/voices/route.ts`; desktop `PackView.tsx` `SRC_OPTS` gains the two (so the desktop filter shows them). Test: `src/app/api/api.test.ts` (or new `sources.test.ts`).

**Interfaces:** `ResourceSource = "upload" | "comfy" | "tts" | "design" | "record" | "camera"`; `SOURCE_LABEL.record = "手机录制"`, `.camera = "手机拍摄"`. Upload body item `{ uploadId, filename, source?: "upload" | "camera" }`; voices body `source?: "upload" | "record"`.

- [ ] **Step 1: Failing test** — post an image upload with `source: "camera"` and a voice with `source: "record"`; expect `resource.source` to be `camera` / `record`; without `source` both stay `upload`; `source: "comfy"` from the client → 400. Use the existing upload helpers in `api.test.ts` (the pasted-voice / upload tests show how to make an upload id).
- [ ] **Step 2: Run** — FAIL (zod strips or 400 on unknown key? either way the assertion on `source` fails).
- [ ] **Step 3: Implement** as listed.
- [ ] **Step 4: Run** test + `pnpm test` + `pnpm typecheck` (labels typed `as const` must cover the union).
- [ ] **Step 5: Commit** `feat(resources): 手机录制 / 手机拍摄 sources`.

### Task 4: Generation-parameter signature on takes (server + shared)

**Files:**
- Create: `src/lib/param-sig.ts`, `src/lib/param-sig.test.ts`
- Modify: `src/lib/db/schema.ts` (`takes.paramSig: text("param_sig")`), run `pnpm db:generate` → `drizzle/0021_*.sql` + snapshot; `src/lib/types.ts` (`Take.paramSig: string | null`, `JobMeta.paramSig?: string`); the takes repo row mapping (`src/lib/repo/takes.ts`); `src/lib/jobs/submit.ts` (meta); `src/lib/comfy/finalize.ts` (`prepareSegment` copies `m.paramSig`, `preparePost` copies the source take's)

**Interfaces:**
- Produces: `paramSig(seg: Pick<Segment, "mode" | "refs" | "refVoice" | "firstRes" | "lastRes" | "durationSec" | "model" | "faceFix" | "sharpen" | "motion">, prompt: string): string`. `prompt` is the text actually generated from: server passes the effective prompt it sends (before `withRefTags`); the phone passes `effectivePrompt(seg, rewriteOn)` from `components/videos/pick.ts`.
- Mode-specific: `ref` includes `refs` (in order) and `refVoice` entries for those refs (sorted by ref); `frames` includes `firstRes`, `lastRes`; `text` neither.

- [ ] **Step 1: Failing tests** `src/lib/param-sig.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { paramSig } from "./param-sig";

const base = { mode: "ref" as const, refs: ["a", "b"], refVoice: { a: "v1" }, firstRes: null, lastRes: null, durationSec: 5, model: "fast" as const, faceFix: false, sharpen: false, motion: true };
describe("paramSig (design GSIG)", () => {
  it("is stable for the same inputs and refVoice key order", () => {
    expect(paramSig(base, "p")).toBe(paramSig({ ...base, refVoice: { a: "v1" } }, "p"));
    expect(paramSig({ ...base, refs: ["a", "b"], refVoice: { b: "v2", a: "v1" } }, "p")).toBe(paramSig({ ...base, refVoice: { a: "v1", b: "v2" } }, "p"));
  });
  it("changes with each generation input", () => {
    const s = paramSig(base, "p");
    for (const v of [
      paramSig(base, "q"), paramSig({ ...base, refs: ["b", "a"] }, "p"), paramSig({ ...base, refVoice: {} }, "p"),
      paramSig({ ...base, durationSec: 8 }, "p"), paramSig({ ...base, model: "standard" }, "p"), paramSig({ ...base, faceFix: true }, "p"),
      paramSig({ ...base, sharpen: true }, "p"), paramSig({ ...base, motion: false }, "p"), paramSig({ ...base, mode: "text" }, "p"),
    ]) expect(v).not.toBe(s);
  });
  it("ignores inputs the mode does not use", () => {
    const t = { ...base, mode: "text" as const };
    expect(paramSig({ ...t, refs: ["x"], firstRes: "f" }, "p")).toBe(paramSig(t, "p"));
    const f = { ...base, mode: "frames" as const, firstRes: "f1" };
    expect(paramSig({ ...f, refs: [] }, "p")).toBe(paramSig(f, "p"));
    expect(paramSig({ ...f, firstRes: "f2" }, "p")).not.toBe(paramSig(f, "p"));
  });
});
```

And in an existing finalize / submit test (find the one asserting `createTake` fields, e.g. `src/lib/comfy/*.test.ts`): a segment job's take gets `paramSig === job.meta.paramSig`; a post take copies its source's `paramSig`.

- [ ] **Step 2: Run** — FAIL (module missing).
- [ ] **Step 3: Implement**
  - `paramSig`: `JSON.stringify([seg.mode, prompt.trim(), seg.mode === "ref" ? seg.refs : null, seg.mode === "ref" ? seg.refs.filter((r) => seg.refVoice[r]).map((r) => [r, seg.refVoice[r]]) : null, seg.mode === "frames" ? [seg.firstRes, seg.lastRes] : null, seg.durationSec, seg.model, seg.faceFix, seg.sharpen, seg.motion])`.
  - Schema column, `pnpm db:generate` (inspect the SQL: one `ALTER TABLE takes ADD param_sig text`), types, repo mapping, `submit.ts` meta `paramSig: paramSig(seg, prompt)` (read how `prompt` is derived there; it must be the pre-tag effective text), finalize copies.
- [ ] **Step 4: Run** tests + `pnpm test` + `pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(takes): record each take's generation parameters (paramSig)`.

### Task 5: 图片描述 in the rewrite inputs (both ends)

**Files:** Modify `src/lib/rewrite-inputs.ts`, `src/lib/repo/subjects.ts` (`segmentRewriteInputs` / `segmentRewriteChanges` pass descs), `src/components/videos/SegmentEditor.tsx:83`, `src/components/mobile/mvm.ts` (`segStale`), `src/components/mobile/mvm.ts` `STALE` map; desktop `RewriteDialog` StaleNote wording if it lists items. Test: `src/lib/rewrite-inputs.test.ts`.

**Interfaces:** `rewriteInputs(seg, subjectResIds, continues?, voices?, descs?: string[])`, `rewriteChanges(…same…)`. `descs`: `${id}:${description.trim()}` for each picture the rewrite describes — `ref`: image refs in order; `frames`: first then last (when images). New helper `pictureDescs(seg, getRes: (id) => Resource | undefined): string[]` in `rewrite-inputs.ts` (pure, used by server and both clients). Change label `"图片描述"`; mobile STALE text `"图片描述已修改"`.

- [ ] **Step 1: Failing tests**

```ts
describe("图片描述 (mobile round 3)", () => {
  const seg = { mode: "ref" as const, refs: ["p1", "a1"], firstRes: null, lastRes: null, prompt: "x", rewrite: null };
  const res = (d: string) => (id: string) => (id === "p1" ? { id, type: "image", description: d } : id === "a1" ? { id, type: "audio", description: "" } : undefined) as never;
  it("records the pictures' descriptions and reports a change", () => {
    const inputs = rewriteInputs(seg, [], false, [], pictureDescs(seg, res("短发")));
    expect(JSON.parse(inputs).descs).toEqual(["p1:短发"]);
    expect(rewriteChanges({ ...seg, rewrite: { inputs } as never }, [], false, [], pictureDescs(seg, res("长发")))).toEqual(["图片描述"]);
  });
  it("leaves rewrites that did not record descs alone", () => {
    const old = JSON.stringify({ mode: "ref", subjects: [], refs: ["p1", "a1"], prompt: "x" });
    expect(rewriteChanges({ ...seg, rewrite: { inputs: old } as never }, [], false, [], pictureDescs(seg, res("长发")))).toEqual([]);
  });
});
```

(Adjust the `rewrite` object shape to `SegmentRewrite`'s required fields as the existing tests in this file do.)
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** — `Inputs.descs?: string[]`; set `k.descs = descs` when non-empty; in `rewriteChanges` add `a.descs !== undefined && differ(a.descs, b.descs) && "图片描述"`. Wire `pictureDescs` into the three callers (server `repo.getResource`, desktop and mobile `state.resources`).
- [ ] **Step 4: Run** test file + `pnpm test` (the 409-on-stale generate tests must still pass) + typecheck.
- [ ] **Step 5: Commit** `feat(rewrite): a changed 图片描述 makes the rewrite stale (both ends)`.

### Task 6: `video-vm.ts` — output settings, export, takes, post (pure, tested)

**Files:** Create `src/components/mobile/video-vm.ts`, `src/components/mobile/video-vm.test.ts`. Modify `src/components/mobile/mvm.ts`: `segView` gains `opts?: { takes?: Take[]; rewriteOn?: boolean }` and `modified = staleReason(...) !== null || segModified(seg, takes, rewriteOn)`; remove `exportRows` (replaced) once Task 10 switches over (delete in Task 10).

**Interfaces (Produces):**
```ts
export function segModified(seg: Segment, takes: Take[], rewriteOn: boolean): boolean;          // picked take has paramSig && differs
export function pickedTake(seg: Segment, takes: Take[]): { take: Take; label: string } | null;  // via vm.takeHistory
export function badText(seg: Segment, video: Video, index: number): string | null;              // 闭环 04 texts (spec §3 片段编辑)
export function specView(video: Video, segs: Segment[], jobs: ActiveJob[]): { offIds: string[]; offSec: number; runOff: number };
export function exportDefaults(video: Video, segs: Segment[]): Record<string, boolean>;          // done && !stale
export function exportView(o: { video: Video; segs: Segment[]; takes: Take[]; order: string[]; sel: Record<string, boolean>; transition: Transition; rewriteOn: boolean }): {
  rows: { id: string; idx: string; name: string; done: boolean; on: boolean; bad: boolean; note: string; danger: boolean }[];
  order: string[]; chosen: string[]; badIds: string[]; modN: number; totalSec: number; blocked: string | null; allOn: boolean };
export function takeRows(seg: Segment, video: Video, index: number, takes: Take[]): { id: string; label: string; on: boolean; latest: boolean; bad: boolean; meta: string; sub: string; file: string; thumb: string | null }[];
export function postView(o: { video: Video; segs: Segment[]; takes: Take[]; jobs: ActiveJob[]; sel: Record<string, boolean>; scale: number }): {
  rows: { id: string; idx: string; name: string; queued: boolean; on: boolean; sub: string }[]; chosen: string[]; allOn: boolean;
  scales: { k: number; ok: boolean }[] };                                                         // ok: postSizeLevel(scaled largest picked take) !== "over"
```
Texts (from the design, spec §3): export notes `生成中 · 不可导出` / `未完成 · 不可导出` / `与视频当前设置不一致` / `v{n}{ · post} · {dur} 秒{ · 已修改}`; `blocked`: `请至少勾选一个已完成片段` / `{n} 个勾选的片段与视频当前设置不一致` / desktop fps text `片段帧率不一致（部分做过插帧）`; total = Σ dur − (transition ≠ none && n > 1 ? 0.5·(n−1) : 0); takes `meta` = `{takeTime} · {genDims} · {dur} 秒`, `sub` = post ? `{post} · 基于 v{m}` : `{模式} · {模型} 生成`; post row sub `{超分排队中 · }v{n} · {W×H} → {W×H}` (scaled with `scaleDims`, 8-px grid as the server).

- [ ] **Step 1: Failing tests** in `video-vm.test.ts`, one `it` per function with a fixture video (16:9, 720P, refine off) and three segments (done-matching, done-stale-dims, running) plus takes:
  - `segModified`: take `paramSig` equal → false; prompt edited → true; take with `paramSig: null` → false.
  - `badText`: dims → `拼接版本是 1280×720，视频当前是 1664×928，导出前需要重新生成。` (after switching the video to 21:9 — compute with `outputLabel`), sig → the Motion/Refine sentence.
  - `specView`: offIds = [stale one], offSec its duration; a running job with `meta.genDims` ≠ outputLabel → runOff 1.
  - `exportView`: default sel excludes stale; moving order changes `chosen` order; transition fade with 3 chosen of 5 s → 14; a selected stale one → `badIds` and `blocked`; modified chosen take → `modN` 1 and note ends `· 已修改`.
  - `takeRows`: newest first, picked flagged `on`, post take sub `SeedVR2 ×2 · 基于 v1`.
  - `postView`: a segment with an active post job → `queued`, excluded from `chosen` and from `allOn` toggling; 720p take → scale 4 not ok (>2K), 2 ok.
- [ ] **Step 2: Run** `pnpm vitest run src/components/mobile/video-vm.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement** using `staleReason`, `outputLabel`, `exportCheck` (for fps), `takeHistory`, `takeTime`, `segSig`, `scaleDims`, `postSizeLevel`, `paramSig`, `effectivePrompt`.
- [ ] **Step 4: Run** file + `pnpm test` (mvm tests still green with the `segView` change).
- [ ] **Step 5: Commit** `feat(mobile): derivations for 输出设置, 导出, 历史版本 and 后处理`.

### Task 7: `tools-vm.ts` — images, voices, FaceSwap, packs (pure, tested)

**Files:** Create `src/components/mobile/tools-vm.ts`, `tools-vm.test.ts`.

**Interfaces (Produces):**
```ts
export function imageLeft(me: Pick<User, "id" | "quotaImages">, usedImages: number, jobs: Pick<ActiveJob, "ownerId" | "kind">[]): number;
export type AiDraft = { wf: "t2i" | "edit"; model: ImageModel; prompt: string; count: 1 | 2 | 4; ratio: string; mp: 0.5 | 1 | 2; rand: boolean; seed: string; refs: string[]; packId: string };
export function aiSize(d: AiDraft): ImageSizeSpec;                       // ratio "跟随原图" → "src"; mp 0.5 → {sm:"cmp", cmp:0.5}; 1|2 → {sm:"mp", mp}
export function aiIssue(d: AiDraft, left: number): string | null;        // 先写提示词 / 先写编辑指令 / 引用编辑需要至少 1 张参考图 / 本月图片额度不足
export function aiModels(config: UserConfig): { v: ImageModel; label: string; hint: string }[];   // IMAGE_MODELS filtered by features krea / moss
export function aiBody(d: AiDraft): Record<string, unknown>;              // POST /api/generate/image body; edit forces model qwen; seed only when !rand && seed
export const VOICE_LANGS: readonly ["中文普通话", "粤语", "English"];
export function designKey(desc: string, text: string, lang: string): string;
export function voiceIssue(o: { kind: "design" | "upload"; desc: string; name: string; hasFile?: boolean; cands?: boolean; pick?: string | null }): string | null; // design L1787 / L1796 texts
export function packSources(res: Pick<Resource, "source">[]): ResourceSource[];   // present ones, in SOURCE_LABEL order
export function newPackIssue(name: string, packs: Pick<Pack, "name">[]): string | null;  // 填写名称后才能创建 / 已有同名资源包
export function fsNext(s: { face: string | null; body: string | null; slot: "face" | "body" }, id: string): typeof s; // design L1813 pick rule
export function toggleAll(ids: string[], sel: Record<string, boolean>): Record<string, boolean>;  // all on → all off, else all on
```

- [ ] **Step 1: Failing tests** — one `it` per function: `imageLeft` counts only my active image jobs; `aiSize` for `跟随原图`/0.5/2; `aiIssue` order (prompt first, then refs, then quota); `aiModels` hides krea when off, shows moss when on; `aiBody` edit → `model: "qwen"`, `refIds`, no seed when random; `voiceIssue` design order `音色描述不能为空` → `先生成候选并试听` → `选择一个候选` → `填写音色名称`, upload order `选择一段参考音频` → `填写音色名称` → `音色描述不能为空` (name trimmed of a trailing ` · `); `packSources` order; `newPackIssue` duplicate; `fsNext` (picking the other slot's image swaps it out; first pick moves the slot); `toggleAll`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** + `pnpm test`.
- [ ] **Step 5: Commit** `feat(mobile): derivations for AI 生图, 音色, FaceSwap and 资源包 tools`.

### Task 8: Shell — new sheets, tab memory, batch 撤销, upload placeholders, my badge, notices

**Files:** Modify `src/components/mobile/shell.tsx`, `src/components/mobile/mvm.ts` (+ `mvm.test.ts`), `src/components/mobile/sheets/SheetHost.tsx`.

**Interfaces (Produces):**
- `Sheet` union adds: `{ k: "spec"; videoId }`, `{ k: "post"; videoId }`, `{ k: "hist"; segId }`, `{ k: "rwopt"; segId }`, `{ k: "newPack" }`, `{ k: "packMore"; packId }`, `{ k: "ai"; packId?: string }`, `{ k: "vdesign"; packId: string; bind?: Bind; back?: Sheet }`, `{ k: "vupload"; packId: string; bind?: Bind; back?: Sheet }`, `{ k: "faceswap" }`, `{ k: "defaults" }`, `{ k: "admin" }`.
- `M` adds `rwModel: string | null; setRwModel(n: string | null)` (session choice, spec §2.12); `uploads: { id: string; packId: string; name: string }[]; addUploads(packId, names): string[]; doneUploads(ids)`; `deferDelete` accepts `{ id: string; ids?: string[]; url: string; method?: "DELETE" | "POST"; body?: unknown; text: string }` — hides `ids ?? [id]`, sends `method`/`body` (also in the pagehide keepalive fetch, with `content-type: application/json`).
- `SheetHost`: backdrop / ✕ / back gesture on a sheet with `back` returns to `back` (spec 第 1 轮 gap 4, closure 05) — implement in `closeSheet`: `if (sheet?.back) return openSheet(sheet.back)` after the guard check. RecordSheet's own 放弃 keeps working.
- mvm: `tabMemory(mem: string[], path: string): string[]` (stores the path under its tab) and the tab button goes to `mem[i] ?? root`, tapping the current tab goes to its root (design L1574); `myBadge(s, meId)` = my active jobs + my running exports; `taskRows` gains `exportId`, post rows sub `{job.meta.post} · {video}`, image rows sub `FaceSwap · {pack}` when the resource name starts with `FaceSwap_`; `newNotices` post success → `{segIdx name} 超分完成 · 新版本已用于拼接` with target `{ k: "seg", …, sheet: "hist" }` (Target gains optional `sheet?: "hist"`; `targetHref` adds `?sheet=hist`); export notices: on the tasks page `下载`, elsewhere `查看` → `/mobile/tasks` (spec 第 1 轮 gap 8).
- Generate toast with position (gap 8): `generate.ts` `submit` reads the new job's `queuePos` after refresh: `已加入 ComfyUI 队列 · 第 {n} 位 · 预占 {d} 秒` (n = queuePos + 1 when > 0, else `开始生成 · 预占 {d} 秒`).

- [ ] **Step 1: Failing tests** (mvm.test.ts): `tabMemory` keeps the last path per tab; `myBadge` ignores others' jobs; `taskRows` export row has `exportId`; `newNotices` post text and target; `targetHref` with `sheet`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (shell + mvm). SegmentScreen reads `?sheet=hist` once like `?voice=`.
- [ ] **Step 4: Run** `pnpm test` + `pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(mobile): shell — new sheets, tab memory, batch 撤销, upload placeholders`.

### Task 9: 视频详情 and 输出设置

**Files:** Modify `VideoScreen.tsx`, `sheets/VideoSheets.tsx` (VideoMoreSheet items); Create `sheets/SpecSheet.tsx`; register in SheetHost.

**Contract:**
- VideoScreen: the output chip becomes a button (`{ratio} · {res label} · {outputLabel}{ · Refine}` + chevron) → `openSheet({k:"spec"})`. Res label: preset or `自定义 0.60MP`.
- VideoMoreSheet items (design L1679–1686): 导出拼接, 后处理 · SeedVR2 超分 (`post`), 输出设置 (`spec`), 关联资源包, 删除视频 (unchanged two-tap).
- SpecSheet (design L707–755, L1690–1705; spec §3 输出设置):
  - Head 「输出设置」 + sub, 完成 closes.
  - 画幅 grid: `RATIOS` from `@/lib/dims` (label + hint), shape box `SHP` as the design (28 px max side); tap → `PATCH /api/videos/:id {ratio}` via `m.run`.
  - 分辨率: three presets (`RES_PRESETS` labels with hints 预览 / 标清 / 高清) + 自定义 (`像素数`); presets below `resFloor(videoSegs, config).mp` disabled with the floor `line` under the grid; 自定义 shows a range input 0.10–0.98 (min = floor) step 0.01 that PATCHes `{res: customRes(mp)}` on `change` end (pointerup / blur, not every input event).
  - Size line: `生成尺寸 {genDims label} · Refine 后 {outputLabel} · 24 fps` (omit Refine part when off). Frames note when any segment is `frames`.
  - `specView`: offNote + button `按当前设置重新生成 {n} 个 · 需 {sec} 秒` → `regenBad(offIds)`; runNote.
  - `regenBad(ids)` (shared helper in `generate.ts`, also used by Task 10): sum seconds vs `m.quota.remaining` → toast `额度不足：需要 {x} 秒，本月剩余 {y} 秒`; else for each id in order call `gen.submitQuiet(id)` (a variant of `submit` without its own toast that returns false on blocker / 409 stale / error), then one toast `已按当前设置重新排队 {n} 个片段{ · {k} 个需先修正}` or `这些片段需要先修正才能生成`.
  - 高级设置 toggle `高级设置 · Motion / Refine` / `收起高级设置`: Motion rows — `参考帧数` select of `MOTION_CTX`, `音频参考帧数` stepper 1..ctx (PATCH `{motion:{ctx, actx}}` with `actx = min(actx, ctx)`); sub `可在片段里单独关闭，第一个片段不衔接`. Refine rows — switch, 放大倍数 1–2 step 0.25 `×`, 精修步数 1–20, 去噪强度 0.05–1 step 0.05, disabled while off; each PATCH `{refine:{…}}`.
- [ ] **Steps:** implement; `pnpm typecheck`; commit `feat(mobile): 输出设置 and the video's new menu`.

### Task 10: 导出拼接 (rework) and cancelling exports

**Files:** Modify `sheets/VideoSheets.tsx` (`ExportSheet` rewrite), `TasksScreen.tsx` (export row 取消), `mvm.ts` (drop `exportRows` + its tests).

**Contract (design L584–612, L1706–1724):**
- Local state `{ order, sel, transition }` initialised from `exportDefaults`; `exportView` renders rows: checkbox button (disabled when not done), idx, name + note (danger colour when bad / 已修改), ↑ ↓ buttons (opacity .3 at the ends). `全选可导出` / `全不选`.
- 转场 `MSeg` 无 / 淡入淡出 / 闪白 → `none` / `fade` / `fadewhite`.
- Bad box + buttons 「取消勾选这些片段」 (drops `badIds`) and 「重新生成 {n} 个」 (`regenBad(badIds)` from Task 9, then closes). Mod info box `{n} 个片段在生成后改过参数，导出用的是改动前的成片。`.
- Start: `POST /api/videos/:id/export {segmentIds: chosen, transition}` → toast `导出已开始 · {n} 个片段` with 查看 → `/mobile/tasks`; disabled while `blocked` or an export of this video runs (`正在导出…`). Footer `{视频名}.mp4 · 完成后可在「任务」下载`.
- TasksScreen export rows: 取消 / 确认取消 (two taps, key `cx:exp:{id}`) → `POST /api/exports/{id}/cancel`, toast `已取消导出`.
- [ ] **Steps:** implement; remove `exportRows` and its tests from mvm(.test).ts; `pnpm test` + typecheck; commit `feat(mobile): 导出 with selection, order, transitions and cancel`.

### Task 11: 片段编辑 additions, 历史版本, AI 改写 options

**Files:** Modify `SegmentScreen.tsx`, `generate.ts` (`rewrite(segId)` uses `m.rwModel ?? config.rwModel ?? first keyed`); Create `sheets/HistSheet.tsx`, `sheets/RwOptSheet.tsx`; register.

**Contract:**
- Under the status row: `badText` red box (闭环 04); the 历史版本 row when the segment has takes: `历史版本 · {n} 个` + right `{超分排队中 · }拼接用 v{k}` (queued when an active `post` job targets the segment) → `hist`.
- 已修改 chip/notes use `segView(..., {takes, rewriteOn})` (Task 6): chip `已修改 · 未重新生成` when `segModified`, the red box when `badText`; bottom bar note2 prefix stays from `genNote` (`view.modified`).
- Next to AI 改写: a 36×36 sliders button → `rwopt` (both hidden when `features.rewrite` off). Busy overlay `{model} 改写中…` (model = the one being used).
- HistSheet (design L757–776, L1733–1736): head 「历史版本」 sub `{idx name} · 选择导出拼接用的版本`, 完成. Rows from `takeRows`: thumb button (play → swaps the thumb for an inline `<video controls autoplay playsInline>` of `fileUrl(take.file)`), label chip, tags 拼接使用 / 最新 / 与当前设置不一致, meta, sub, 「用于拼接」 → `POST /api/segments/:id/take {takeId}` toast `v{n} 已设为拼接版本`. Footer note (design L775).
- RwOptSheet (design L778–790, L1737–1751): models from `state.config.models` — sub `{provider} · Key {key}` or `未配置 API Key` (key masked `••••abcd`, empty = none); keyless rows dimmed, tap → toast `「{name}」未配置 API Key，请联系管理员`; keyed tap → `m.setRwModel(name)`. `autoL` per spec §3 (admin / non-admin variant). 「复制改写指令」: on open `api.get<{instruction}>(/api/segments/:id/rewrite)` into state; tap → `copyText(instruction)` synchronously in the handler (no await before the clipboard call) → toast `改写指令已复制，可粘贴到任意大模型` / `复制失败`; while not loaded the button shows `准备指令…` disabled. Bottom 「用 {model} 改写」 → close and run the page's rewrite (same as the AI 改写 button). If the prompt is empty: toast `先写提示词` (copy) / button disabled.
- 选择音色 bottom (design L537–541): three buttons 录制 / 上传 / AI 设计 opening `record` / `vupload` / `vdesign` with `bind` and `back: {k:"voice", …}`; `移除音色` full width under them; note `新建的存入「{pack}」`.
- [ ] **Steps:** implement; typecheck; commit `feat(mobile): 历史版本, 改写模型与指令, and the segment's 不一致 / 已修改 notes`.

### Task 12: 后处理 · SeedVR2

**Files:** Create `sheets/PostSheet.tsx`; register.

**Contract (design L832–855, L1752–1766):** rows from `postView` with checkboxes (queued rows dimmed, tap → toast `该片段已在超分队列中`), 全选 / 全不选; 放大倍数 `MSeg` 1.5× 2× 3× 4× (not-ok scales disabled, with a line `超过 2K 的倍数不可用`), default `defaultPostScale(largest picked take dims)`; 高级设置 `高级设置 · 采样 / 种子 / 调色 / 模型`: 随机种子 switch (on hides 种子, 闭环 07), 种子 text (digits only), 采样器 / 调度器 / 色彩校正 / DiT 模型 / VAE selects from `SV_OPTS` (labels strip `seedvr2/` and `.safetensors`), 去噪 0–1 step 0.05, 分块处理 switch, 分块重叠帧 0–16 (disabled when split off); 恢复默认参数 → `DEF_SV`. Params persist in `localStorage["h3studio-post-sv"]` (try/catch; same JSON as the desktop's — read `PostDialog.tsx` for the exact shape and parse with `SeedVR2Schema.safeParse`). Submit `放大 {n} 个片段 · {s}×` / `请选择片段` → `POST /api/videos/:id/post {segmentIds, sv: {...sv, scale}, interp: false}` → close, toast `SeedVR2 ×{s} 已加入队列 · {n} 个片段` with 查看 → tasks. Empty state `还没有已完成的片段，生成后再来放大。`.
- [ ] **Steps:** implement; typecheck; commit `feat(mobile): 后处理 · SeedVR2`.

### Task 13: 资源包 list and page — new pack, tools, …, sources, multi-select, placeholders, 添加

**Files:** Modify `PacksScreen.tsx`, `PackScreen.tsx`, `sheets/PackSheets.tsx` (`UploadSheet` items, camera `source`); Create `sheets/NewPackSheet.tsx`, `PackMoreSheet` (in `PackSheets.tsx`); register.

**Contract:**
- PacksScreen (design L323–334, L1878–1883): sub `按主题归类素材 · 一个资源包可被多个视频关联`; 「+」 → `newPack`; tools grid (3 columns): AI 生成图片 (`文生图 · 引用编辑`) → `ai`; AI 设计音色 (`3 个候选试听`) → `vdesign` with the first pack; FaceSwap (`2 张图 → 1 张图`, only `featureOn(config,"tools")`) → `faceswap`; then `全部资源包`; hidden (deferred-deleted) packs are filtered out.
- NewPackSheet (design L977–987, L1803–1804): name, desc; footer line `newPackIssue ?? 创建后可直接上传或用 AI 生成素材`; 创建资源包 → `POST /api/packs {name}` then `PATCH {description}` if any → go to the pack and open `upload`; toast `已创建「{name}」 · 现在添加素材`.
- PackScreen: top bar 「添加」 (upload icon) + 「…」 → `packMore`. Source chips when `packSources(all).length > 1` (`全部来源` + labels). Type chips unchanged. Multi-select mode (local state; leaving the page ends it, which covers 闭环 09 since tabs navigate): tile check circle (design L383), tap toggles; bottom bar `已选 {n} 个` · 全选/全不选 (`toggleAll` over the filtered list) · 取消 · 删除 (two taps `确认删除 {n} 个`) → `deferDelete({ id: "batch:"+ids.join(), ids, url: "/api/resources/delete", method: "POST", body: { ids }, text: "已删除 {n} 个资源{ · {k} 处引用需重选}" })` (k = Σ `resourceUses`).
- PackMoreSheet (design L1903–1907): 选择多个 → closes, enters multi-select (via a `?select=1` param or an `M` flag the page reads once); AI 生成图片 → `ai` with this pack; 删除资源包 two taps, armed label `删除「{name}」及 {n} 个资源 · 再点一次确认`, then `deferDelete({ id: pack.id, url: "/api/packs/{id}", text: "已删除资源包「{name}」{ · {v} 个视频已解除关联}{ · {g} 张生成中的图片已终止}" })` and go to `/mobile/packs`. Sub `{n} 个资源{ · 关联 {v} 个视频}`.
- Placeholders: UploadSheet registers `m.addUploads(packId, names)` before uploading and `doneUploads` after (success or error); PackScreen shows them first in the grid as spinner tiles `上传中` (design L1890 `busy`).
- UploadSheet head `添加到「{pack}」`, sub `上传、拍摄、录制或用 AI 生成；音色需写描述后保存`; six items (design L1891–1897): 拍照 (uploads with `source: "camera"`), 从相册选择, 录制音色, 上传音色文件 (`vupload`), AI 设计音色 (`vdesign`), AI 生成图片 (`ai` with this pack).
- [ ] **Steps:** implement; typecheck; commit `feat(mobile): 资源包 — new pack, tools, sources, multi-select, 删除资源包`.

### Task 14: AI 生成图片

**Files:** Create `sheets/AiImageSheet.tsx`; register.

**Contract (design L857–912, L1767–1785):** draft (`AiDraft`) in component state, `packId` from the sheet or the first pack; view = form or 选择参考图 picker (pack chips, 3-column image grid, `@n` badge, 再点一次移除, max 3 → toast `最多选择 3 张参考图`, 完成 returns). Form: 文生图 / 引用编辑 `MSeg` (sub `提示词 → 图片` / `参考图 + 指令 → 编辑 / 融合，最多 3 张参考图`; switching sets ratio to `16:9` / `跟随原图`); 生图模型 `MSeg` from `aiModels` (t2i only, when more than one) with hint; 参考图 strip `参考图 · {n}/3` (thumbs, ✕, 添加); 提示词 / 编辑指令 textarea with the design placeholders; 数量 1 张 2 张 4 张; 比例 options per mode + `输出尺寸 {sizeLabel(aiSize(d), "跟随第 1 张参考图")}`; 存入资源包 select (main area); 高级设置 `高级设置 · 像素数 / 种子`: 像素数 select `0.5 MP · 快速` / `1 MP · 标准` / `2 MP · 高清`, 随机种子 switch, 种子 text (hidden when random); `features.wfHint` → `工作流 · {recipe label for img_t2i_{model} or img_edit}`. Footer `消耗 {count} 张 · 本月剩余 {imageLeft} 张`, the issue line, 生成 → `POST /api/generate/image aiBody(d)` → close, clear prompt and refs, toast `已提交至 ComfyUI · {n} 张图片` with 查看 → tasks.
- [ ] **Steps:** implement; typecheck; commit `feat(mobile): AI 生成图片`.

### Task 15: AI 设计音色, 上传音色, and the record sheet's source

**Files:** Create `sheets/VoiceDesignSheet.tsx`, `sheets/VoiceUploadSheet.tsx`; Modify `sheets/RecordSheet.tsx` (`source: "record"` when recorded on the page; ✕ with `back` returns to it — via shell Task 8); register. Shared: move `TAGS` / tag toggling into `src/components/mobile/VoiceTagRows.tsx` used by all three.

**Contract:**
- VoiceDesignSheet (design L914–945, L1786–1794): sub = bind ? `保存后直接用作 {at} {label} 的音色` : `描述想要的声音，生成 3 个候选试听后保存`; 音色描述 (required, red border when candidates exist and empty) + tag rows; 试听文本 (default `夜色压低了整座城市，雨声把所有脚步都藏了起来。`); 语言 `MSeg` of `VOICE_LANGS`; 生成按钮 `生成 3 个候选` / `重新生成 3 个候选` / busy `生成中…` → `POST /api/voice-design {desc, text, lang}` → poll `GET /api/voice-design/{job.id}` every 1.5 s while the sheet is open until `status` success/error (error → toast); candidates `候选 A · 贴近描述` with play (`m.player.toggle(id, fileUrl(c.file))`) and bars from `c.peaks` (`resampleBars`), pick ✓ (default A); stale box when `designKey` ≠ the key at generation (闭环 08 text, design L929); 名称, 存入资源包 select; footer issue + `保存音色` / `保存并使用` → `POST /api/voice-design/{id}/save {pick, name, packId, desc, bind?}` where `bind = {segmentId, resId}` only when the picture already has a 音色 or `voiceFull` is null; toast `音色「{name}」已存入「{pack}」{，并用作 {at} {label} 的音色 | · 音频位已满，未绑定}`; then back to `back` if any, else close. Validation via `voiceIssue`.
- VoiceUploadSheet (design L947–975, L1795–1804): file picker `accept="audio/*,.wav,.mp3,.m4a,.flac"` (big dashed button `选择参考音频` / `清晰的单人说话，5–15 秒 · WAV / MP3 / M4A`), after choosing: play the local blob, `{file name} · {m:ss}` (from an `Audio` element's duration), 更换; 名称 (prefilled `{label} · ` when bound, else `新音色 · ` on first file), 语言, 音色描述 + tags, 逐字文本 · 可选, 存入资源包; save → `api.upload(file)` → `POST /api/packs/{packId}/voices {uploadId, filename, name, desc, text?, lang}` → bind as RecordSheet does → same toast pattern.
- [ ] **Steps:** implement; typecheck; commit `feat(mobile): AI 设计音色 and 上传音色; recordings are 手机录制`.

### Task 16: FaceSwap

**Files:** Create `sheets/FaceSwapSheet.tsx`; register.

**Contract (design L989–1022, L1805–1818):** slots Face (`提供脸部`) / Body (`被换脸`) with the selected one outlined, swap button between; hint `点选下方图片作为 Body（被换脸的人物）` / `… Face（提供脸部）`; pack chips `全部` + packs; image grid (ready images, `Face` / `Body` badges) using `fsNext`; 存入资源包 select (`跟随 Body` until a body is chosen, sub `默认存入 Body 所在资源包`); footer `输出尺寸跟随 Body · 消耗 1 张图片额度 · 剩余 {imageLeft} 张`; 开始 FaceSwap (disabled until both) → `POST /api/tools/faceswap {faceId, bodyId, packId}` → close, reset, toast `FaceSwap 已加入队列 · 存入「{pack}」` with 查看 → tasks. Only reachable when `features.tools` is on.
- [ ] **Steps:** implement; typecheck; commit `feat(mobile): FaceSwap`.

### Task 17: 任务 and 我的 — 全部终止, status line, 默认设置, 管理员配置

**Files:** Modify `TasksScreen.tsx`, `MeScreen.tsx`; Create `sheets/DefaultsSheet.tsx`, `sheets/AdminSheet.tsx`; register.

**Contract:**
- TasksScreen: sub `{ComfyUI 已连接 | ComfyUI 未连接 · }按顺序执行 · 生成中的秒数会先占用额度` (status part only with `features.comfyStatus`, from `state.comfy.connected`); 全部终止 button (design L404–409) when my active jobs ≥ 2 and `features.queue`: `全部终止` / `再点一次全部终止` → `POST /api/queue/cancel {all:true, mine:true}` toast `已终止全部 {n} 个任务 · 预占的额度已释放`. Post rows open the segment with `?sheet=hist`; image rows open the pack.
- MeScreen: role chip; drop the "请在电脑端使用" line; rows card (design L484–492): 默认设置 (`画幅、清晰度、片段模式与时长、改写模型`) → `defaults`; for admins 管理员配置 (`模板与每位成员的工作流、功能开关、模型 Key`) → `admin`.
- DefaultsSheet (design L1024–1044, L1819–1823): 默认画幅 grid (`RATIOS`), 默认分辨率 `MSeg` presets, 默认生成模式, 默认片段时长 5/8/10/15 (+ current if other), rows: 默认视频模型 select (`VIDEO_MODELS` / `MODEL_LABEL`), 默认改写模型 select (keyed models; sub `没有已配置 Key 的模型` when none), 改写后自动使用改写稿 switch. Non-admin: everything disabled, a top note `默认设置由管理员配置`. Admin: each change → `PUT /api/admin/configs/{me.id}` with `{...state.config, ...patch}` (masked keys are kept by the server) → refresh.
- AdminSheet (design L1046–1118, L1824–1838; spec §1): on open `GET /api/admin/configs` → `{template, users}`; target chips `模板` + each user's name; tabs 服务 / 工作流 / 功能 / 模型. Saving: `PUT /api/admin/configs/{owner}` (`template` or user id) with the whole edited config; switches and selects save at once; text inputs (ComfyUI 地址, keys, new-model fields) keep a local draft and save on blur. 服务: ComfyUI 地址 + 测试连接 → `POST /api/admin/test-comfy {url}` → toast with the result. 工作流: per `CAPS` a `RECIPES` select, `模板：…` line when differing from the template, 768p line (`recipeFor(c, cap).minMp`). 功能: per `FEATS` label + desc + switch, `与模板不同` tag. 模型: each `{name}` (默认 chip) · `{provider} · {endpoint}` · API Key input (placeholder `sk-…`, sub `未配置，成员无法选用` when empty) · 设为默认 (refuses without key: toast `先填写 API Key`) · 删除 two taps (refuse the last one: `至少保留一个模型`); 添加模型 form (名称, 服务商, 接口地址, API Key) → append with a new id (`crypto.randomUUID().slice(0,8)` prefixed `m_`), duplicate name → toast `模型名称已存在`. After saving my own config also `m.refresh()`.
- [ ] **Steps:** implement; typecheck; commit `feat(mobile): 全部终止, 默认设置 and 管理员配置`.

### Task 18: End-to-end, screenshots, final verification

**Files:** Modify `scripts/mobile-e2e.mjs`.

- [ ] **Step 1:** Read the script's setup (instance start, seeding, helpers `locate` / `click` / `taps`, screenshot naming). Seed what the new flows need through the API and the DB the script already uses: a video with two done segments whose takes match (copy a synthetic mp4 made with ffmpeg as earlier fixtures do), one with two takes (v1, v2), a voice resource, two images; an admin and a plain user.
- [ ] **Step 2:** Add checks (each `ok(name, cond)`):
  - 输出设置: open from the chip; tap 21:9 → the PATCH body has `ratio`; the off note `与当前设置不一致` and `按当前设置重新生成 2 个 · 需 10 秒` appear; switch back.
  - 导出: rows default-checked; ↓ swaps order (the POST body's `segmentIds` order follows); 淡入淡出 → `transition: "fade"`; start → an export row in 任务 with 取消; two taps → `/cancel` POST and `已取消导出`.
  - 历史版本: open, 「用于拼接」 on v1 → POST `/take` with that id; the row shows 拼接使用.
  - 后处理: select both, 2× → POST `/post` with `interp:false` and `sv.scale` 2; the error toast (ComfyUI unreachable) is shown, not a crash.
  - 新建资源包: duplicate name refused; creating opens 添加 with six items.
  - 多选: select 2 → 删除 twice → tiles gone → 撤销 → back; again without 撤销 → after 5 s the batch POST was sent once.
  - AI 生图: empty prompt issue shown; fill, 2 张 → POST body `count:2`, `packId`; FaceSwap tool hidden when `tools` off (default).
  - 设计音色 / 上传音色: required-field issues in order; 上传 with a synthetic wav → POST `/voices` with `lang` and the resource appears.
  - 默认设置: plain user sees `默认设置由管理员配置` and disabled controls; admin changes 默认片段时长 → PUT body; 管理员配置: switch 功能 → PUT for the chosen target only.
  - Tab memory: from a segment page tap 资源包 then 视频 → back on the segment.
  - Screenshots: every new sheet, light and dark.
- [ ] **Step 3:** Run it (stop the user's 3100 dev server first; restart it with `pnpm dev` afterwards in the background) — Expected: all checks pass. Look at every screenshot.
- [ ] **Step 4:** `pnpm test`, `pnpm typecheck`, `pnpm build` — all pass.
- [ ] **Step 5: Commit** `test(mobile): round 3 end-to-end — tools, export, takes, settings`.

## Final review

Package the branch range from the commit before Task 1 (`74e04dc`… the plan commit) to HEAD; dispatch a fresh reviewer on the most capable model with the spec, this plan's Review Focus, and the ledger's rulings; fix Critical / Important findings with a failing test each; report rulings and deferred minors.
