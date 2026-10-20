# H3 视频工坊 — Design Spec

Date: 2026-10-05 · Status: approved in chat, pending written-spec review

## 1. Goal

A standalone, single-user Next.js app in `~/ws/h3-video` that implements the Claude Design
prototype **「视频生成平台 柔和版」** (project `0cf9eecf-ee47-4071-a6a0-4a4837425f38`) with real
generation on the ComfyUI instance at `http://100.64.0.16:8288` (host `video-pc`, tenant `alex`,
RTX 5090 32 GB, ComfyUI 0.38). Workflows are ported from
`~/Downloads/video-pipeline/web` (newest working-tree code; H3 templates only exist in git `HEAD`).

Success: every screen and dialog of the design works end-to-end against video-pc — packs with
upload / AI image / TTS, voices, videos composed of H3 segments (文字 / 首尾帧 / 引用) with AI prompt
rewrite, a live ComfyUI queue with cancel, and stitched MP4 export.

### Decisions made with the user

| Topic | Decision |
|---|---|
| Scope | Everything in the design, delivered in one go |
| Where it runs | Local Mac (`pnpm dev` / `pnpm start`), ComfyUI reached over Tailscale |
| Video models | Three options: **MiniMax H3**（标准 20 步）/ **MiniMax H3 Turbo**（8 步 LoRA）/ **MiniMax H3 Fast**（ErosMax beta6 · 10 步，可换 4 步融合模型 / beta4） |
| Output resolution (design update 2026-10-05) | 360P / 480P / 720P presets (0.2304 / 0.4096 / 0.9216 MP) or custom 0.10–0.98 MP; dims per the design formula (multiples of 8). Replaces 768P/2K; the RTX 2K path was removed |
| Architecture | Next.js App Router monolith + SQLite + in-process ComfyUI job tracker |
| Default new-segment model | MiniMax H3 Turbo (changeable in 全局设置) |
| Run mode (design update 2026-10-05) | Dev/Prod switch. Per-capability recipes chosen from real video-pc variants (Qwen 12/25 steps, Krea LoRA, H3 INT8/W6A8 weights) and per-mode module visibility; hidden modules are disabled server-side too |

### Out of scope

Auth / multi-user; H3 advanced modes (audio-drive, keyframes>2, extend, chain, mask, charsheet,
standalone upscalers); continuity motion context; live preview images (design shows % only);
migrating data from `web`'s `pipeline.sqlite`.

## 2. Stack & layout

- Node 22 (mise), pnpm, latest stable Next.js (App Router) + React 19, TypeScript strict,
  better-sqlite3 + drizzle-orm, zod, vitest. Network installs use the `proxy` shell function
  (`http://127.0.0.1:1080`). `ffmpeg`/`ffprobe` from Homebrew run locally.
- No UI kit dependency. Icons: the design's Lucide path set ported to a local `<Icon name>` component.

```
src/
  app/
    layout.tsx, page.tsx            # mounts <Workbench/> (client)
    globals.css                     # DS tokens (light + dark) + component classes from _ds/styles.css + 柔和版 overrides + shared hover/focus classes
    api/...                         # Route Handlers (section 9)
  components/                       # Workbench shell, views, dialogs (design inline layout styles kept; hover/focus states as global classes)
  lib/
    db/ (schema.ts, index.ts, migrate)
    comfy/ (client.ts, tracker.ts, finalize.ts)
    workflows/ (h3.ts, fast.ts, reference-inputs.ts, rtx.ts, qwen-image.ts, tts.ts)
    dims.ts, prompt-tags.ts, tts-script.ts, rewrite.ts, llm.ts, export.ts, media.ts, files.ts
data/                               # gitignored: app.sqlite, files/, thumbs/, exports/
```

## 3. UI (fidelity to the design)

The design file is the source of truth for layout, copy, and states. Views are client state
mirrored into the URL (`?view=packs|pack|videos|video|voices&id=…&seg=…`).

- **Header**: brand「H3 视频工坊」, nav 资源包 / 视频 / 音色管理 with counts, 全局设置, theme toggle
  (persisted in `localStorage` key `h3studio-theme`, `data-theme` on `<html>`), real ComfyUI
  status (已连接 / 未连接 from `/system_stats`), tag「MiniMax H3」, **queue popover** listing this
  app's tasks (state tag, name, kind · where, workflow · promptId, progress bar for the head task,
  终止 per task, 全部终止).
- **资源包 list**: cards with a 4-tile mosaic (real thumbnails), counts per type, linked video count;
  新建资源包 creates「未命名资源包」 and opens it with the name input focused.
- **资源包 detail**: inline-editable name/description, 关联视频 tags, type filter (全部/图片/视频/音频 +
  counts), source filter (全部/上传/ComfyUI/TTS), thumbnail grid (generating overlay with % and 终止),
  actions 上传 / TTS 合成 / ComfyUI 生成.
- **音色管理**: table (name + language, play button + waveform bars from real peaks + duration,
  reference text, 已合成 count, 用于合成 / delete); 上传音色 dialog.
- **视频 list**: cards with a segment status strip, summary, linked packs; 新建视频 uses settings
  defaults and creates segment「片段 1」.
- **视频 editor**: top bar (back, editable name + summary, 资源包 button → 关联资源包 dialog, output
  button `ratio · res` → 视频输出设置 dialog, layout seg A/B/C, 导出拼接). Three layouts exactly as
  the design's `LAYOUTS` table, collapsible 片段 and 资源 panels (rail mode). Resource panel: tabs for
  linked packs + 「其他资源包」, type tabs, pick hint per mode. Segment editor: index, name, status tag,
  mode seg (文字/首尾帧/引用), first/last slots or ref grid (max 9 with the subjects, `@n` badges), 提示词 with 原始/改写 tabs
  + AI 改写 dialog (design v21) + 生成使用 (原始/改写), 时长 seg (5/8/10/15s + custom 2–15; the floor was 5 s until 2026-10-21),
  模型 select (3 options), 生成 button + workflow name, 删除片段; preview pane (video player when done,
  queue position / progress / 终止生成 when running, 尚未生成, failure with real error + 重试),
  stale-resolution notice.
- **Dialogs**: 预览 (image / video / audio player; kv metadata in a grid under the player (design v26, auto-fill ≥180px,
  prompt / script / error take a whole row); right column 超分 card, 图片描述, 被引用于; 删除, 下载, 加入当前片段),
  AI 生成图片 (文生图 / 引用编辑, ref pool picker ≤3 with `@n` order, prompt, 数量 1/2/4, 比例与分辨率
  sub-dialog, 种子), 比例与分辨率, 全局设置 (默认值 / 模型管理 / ComfyUI tabs), TTS 合成语音, 上传,
  上传音色, 关联资源包, 导出拼接, 视频输出设置; toast at bottom center.
- Copy changes vs. design: 首尾帧 hint becomes「首尾帧图片会按画幅居中裁剪」; image MP options become
  1MP / 2MP / 2.4MP and custom range 0.5–2.4 MP (Qwen cap); sizes align to 32 px. 比例与分辨率 follows design v13
  (比例 + 尺寸: MP levels / 自定义像素数目 / 自定义宽 × 高, spec `{sm: mp|cmp|wh, ratio, mp, cmp, cw, ch}`; the old
  `{mode: preset|custom}` shape is still accepted); 自定义宽 × 高 is 256–4096 a side (design 64) and ≤ 2.4 MP.
- Additions vs. design: ghost trash buttons「删除资源包」(pack detail header) and「删除视频」(editor top bar),
  each behind a confirm — the prototype has no way to delete them.
- Video ratios add 3:2 (照片横版) and 2:3 (照片竖版) to the design's six, ordered widest first; the ratio cards shrink to
  ≥68 px so all eight fit one row of 视频输出设置.
- 上传 also takes a paste anywhere while the dialog is open (clipboard files only; text is ignored) and uploads at once
  like a drop. Clipboard images arrive as `image.png` or nameless, so they are renamed `粘贴_YYYYMMDD-HHMMSS[_n].<ext>`;
  files copied from Finder keep their names. The hint reads「拖拽或粘贴文件到此处，或 选择文件」.
- Empty states (no packs / no videos / no voices / empty pack) use the design's empty-segment style.

## 4. Data model (SQLite, `data/app.sqlite`)

IDs are short random strings with a type prefix (`pk_`, `rs_`, `vo_`, `vd_`, `sg_`, `jb_`, `ex_`).
Timestamps are epoch ms.

- `settings(key TEXT PK, value JSON)` — one row `app`:
  `{defRatio, defRes, defMode, defDur, defVideoModel, rwModel, autoUseRw, ttsSpeed, comfyUrl, models:[{id,name,provider,endpoint,key}]}`.
  Defaults from the design (`comfyUrl` default `process.env.COMFY_URL ?? "http://100.64.0.16:8288"`).
  The models list starts empty; if `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY` are set in `.env.local`,
  the first load seeds one entry from them. With no model configured, AI 改写 is disabled with a hint.
  API responses mask keys (`••••last4`); a PUT that sends a masked key keeps the stored key.
- `packs(id, name, description, created_at)`.
- `resources(id, pack_id, type image|video|audio, source upload|comfy|tts, name, file, thumb,
  width, height, duration_sec, status ready|generating|failed, meta JSON, job_id, created_at)`.
  `meta`: `{workflow, prompt, seed, size, voiceIds, text, speed, error}`.
- `voices(id, name, lang, ref_file, ref_text, duration_sec, peaks JSON, uses INT, created_at)`;
  alias = `name.split(' · ')[0].trim()`.
- `videos(id, name, ratio, res 360P|480P|720P|<n>MP, created_at)`; `video_packs(video_id, pack_id)`.
- `segments(id, video_id, position, name, mode text|frames|ref, model standard|turbo|fast,
  duration_sec, prompt, rewrite JSON {text, model, meta, use: orig|rw}, first_res, last_res,
  refs JSON [resId], status draft|running|done|failed, stopped INT, output_file, thumb,
  gen_ratio, gen_res, gen_dims, error, job_id, seed)`.
- `jobs(id, kind segment|image|tts, target_id, prompt_id, status queued|running|success|error|cancelled,
  progress REAL, workflow_name, label, where_label, remote_inputs JSON, error, created_at,
  started_at, finished_at)`.
- `exports(id, video_id, status running|done|failed, progress, file, error, created_at)`.

Deleting a resource clears it from segment slots/refs (confirm dialog lists 被引用于). Deleting a
pack deletes its resources (and files) and unlinks videos. Deleting a video deletes its segments.

## 5. ComfyUI integration

### Client (`lib/comfy/client.ts`)
Base URL from settings. Functions: `systemStats()`, `upload(localPath, remoteName)` via
`POST /upload/image` (multipart, `type=input`, `overwrite=true`, field `image` — used for images,
audio and video), `queuePrompt(graph)` → `POST /prompt {prompt, client_id: APP_CLIENT_ID}`,
`interrupt(promptId)` → `POST /interrupt {prompt_id}`, `deletePending(ids)` → `POST /queue {delete}`,
`getQueue()`, `getHistory(id)`, `view(filename, subfolder, type)`, `free()`,
`cleanup(files)` → `POST /vp/stateless/cleanup`, `deleteHistory(id)`.
Remote input names are stable: `h3v_<resourceId or voiceId>.<ext>` so re-uploads overwrite.

### Tracker (`lib/comfy/tracker.ts`, singleton on `globalThis`)
- One WebSocket `ws://<host>/ws?clientId=APP_CLIENT_ID` (reconnect with backoff). Handles
  `progress {value,max,prompt_id}`, `executing {node,prompt_id}`, `execution_start`,
  `execution_error`, `execution_success`/`executing node=null`.
- Progress: sampler node progress `value/max` mapped to 5–90 %; decode/upscale/save stages 90–99 %;
  100 % on finalize. Stored on the `jobs` row (throttled DB writes, ≤ 2/s).
- Reconciler every 2 s while any job is queued/running: `/queue` (running/pending + queue position
  including foreign tasks) and `/history/<id>` for completion — covers missed WS events and app
  restarts. A job missing from both queue and history for > 30 s after start → error
  「ComfyUI 丢失了该任务」.
- Started lazily by the first API call (`ensureTracker()`), resumes active jobs from the DB.

### Finalize (`lib/comfy/finalize.ts`)
On success: download each output (`type:"output"`) via `/view` into `data/files/<kind>/…`, remux
MP4 with `ffmpeg -c copy -movflags +faststart`, probe dims/duration with `ffprobe`, make a thumbnail
(`ffmpeg` frame grab → `data/thumbs/<id>.jpg`, images scaled to 480 px), update the target
(segment → `done` + `output_file` + `gen_*`; resource → `ready`; TTS → apply speed, then `ready`),
then `cleanup` uploaded inputs + outputs on the server and delete the history entry.
On error: target → `failed` with ComfyUI's error text (≤ 500 chars).

### Cancel
Running → `interrupt(promptId)`; queued → `deletePending([promptId])`; job → `cancelled`.
Segment → `draft` + `stopped=1` (label「已终止」). Generating resource → row and files removed
(matches design). 全部终止 applies to every active job of this app.

## 6. Workflows (`lib/workflows/`)

Ported from `web` working tree: `buildClip` family in `src/lib/comfy/workflows.ts`, `fast.ts`,
`video-upscale.ts` (not used), `reference-inputs.ts`, `qwen-image.ts`, `buildDialogueTts`.
Native attention (no `PatchFlashAttentionKJ`), as in the newest working-tree decision.

Model files (on video-pc under `models/…/minimaxh3/`):
`minimax_h3_fl2va_pruned_int8_convrot`, `minimax_h3_ref2va_pruned_int8_convrot`,
`qwen3vl_32b_minimax_h3_nvfp4_awq` (CLIPLoader type `minimax`), `minimax_h3_video_vae_fp16`,
`minimax_h3_audio_vae_fp32`, LoRAs `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16`,
`minimax_h3_ref2v_turbo_8step_v1.0_768p_comfyui_bf16`, Fast model
`minimax_h3_fused_refdelta_r1024_turbo8_mystic07_int8_convrot` (DiffusionModelLoaderKJ).

| Segment mode | standard / turbo | fast |
|---|---|---|
| 文字 text | FL2VA + `MiniMaxH3ImageToVideo` (prompt only) | `buildFastVideo t2v` |
| 首尾帧 frames | FL2VA + `MiniMaxH3ImageToVideo` with `first_frame` (required) / `last_frame` (optional) | `buildFastVideo i2v` |
| 引用 ref | REF2VA + `MiniMaxH3ReferenceToVideo` (`ref_image_size:"max"`: refs kept up to a 2048 short edge for identity fidelity) + reference inputs | `buildFastVideo r2v` |

- standard: 20 steps, no LoRA; turbo: LoRA + 8 steps; both `res_multistep`, `simple` scheduler.
  Audio decoded from the sample (`VAEDecodeAudio`) and muxed by `CreateVideo` (24 fps).
- Frame count: `miniMaxH3Length(d) = raw + ((5 - raw % 17 + 17) % 17)`, `raw = max(5, round(d·24))`.
- **Dimensions** (`lib/dims.ts`, the design's `dimsWH`): `w = round(√(mp·10⁶·a/b)/8)·8`,
  `h = round(w·b/a/8)·8`, then shrink the longer side by 8 until `w·h ≤ 0.98 MP`
  (16:9 720P = 1280×720, 480P = 856×480, 360P = 640×360).
- **32-pixel grid**: H3 floors width/height to multiples of 32 (verified: 640×360 in → 640×352 out), so
  generation runs at each side rounded **up** to 32 and an `ImageScale {crop:"center"}` after `VAEDecode`
  trims back to the exact output size.
- **First/last frames**: every variant routes `LoadImage → ImageScale {width,height,
  upscale_method:"bilinear", crop:"center"}` so outputs exactly match the video dims.
- **Motion / Refine** (per video, design v7; `videos.motion` / `videos.refine`, `segments.gen_sig`):
  Motion (design v9: per segment `segments.motion`, `defaultMotion(mode)`: on, off for 首尾帧, applied on create and on a mode switch without an explicit `motion`; never for the first segment;
  per-video parameters context 22 / audio 22, context ∈ `MOTION_CTX` 5 / 22 / 39 / 56 (17k+5: one native H3 clip guide; other
  lengths fall back to per-frame stills, so stored values snap to the nearest), audio 1..context; take signature =
  segSig(video, seg, index)) pins the previous segment's finished take (`LoadVideo → GetVideoComponents`) with
  `MiniMaxH3MotionContext` (video encode, head, crop center, timeline audio). As in Director's 段间引导
  (generation_frame_budget), the sample is h3Frames(h3Length(duration) + context); after decode `ImageFromBatch` / `TrimAudioDuration` keep
  context + h3Length(duration) frames of picture and sound (the trim node rejects sound off its frames by > 0.5%) and `MiniMaxH3MotionContextTrim` drops the head from picture + sound, so a connected
  segment delivers its full length (standalone Motion Context / the Extender deliver `context` frames short). A 15 s
  connected segment samples 396 frames, beyond H3's trained 124–362. Frames mode with Motion follows Director fl2v: the
  context replaces the first frame (not uploaded, not required; the editor marks the slot unused and an unfocused
  resource click fills the last frame), and `VideoPipelineShiftH3Guides` moves the last-frame guide to the last
  delivered frame (context + h3Length − 1). Without a finished previous take nothing is pinned and the first frame is
  required again. Refine
  (default off, scale 1–2, steps 1–20, denoise 0.05–1): `MMH3LatentUpscaleWithModelParams` (conv_v1 bf16 upscaler) +
  `MMH3UltimateUpscale` re-sample at `refineCanvas` (32-aligned, ≥ final) with conditioning rebuilt at that size;
  audio decoded from the first pass; final = output × scale on the 8 grid. A take is stale when `gen_sig`
  (design vidSig) or its final size differs from the video's; legacy takes count as default settings.
  Refine is latent only again (design v24); `vRefine` / `RefineSchema` drop v23's `method` / `sv`.
- **后处理 · SeedVR2** (design v24): header 「后处理」 → PostDialog (finished segments with their picked take, 全选,
  focus preview + prompt, SeedVR2 params kept in localStorage `h3studio-post-sv`, 当前尺寸 → 放大后).
  `POST /api/videos/[id]/post {segmentIds, sv}` → `submitPost`: per segment (done, picked take on disk, no active post
  job, not generating) a `post` job: upload the take, `buildPostGraph` = LoadVideo → GetVideoComponents → video-pc's
  `utility_seedvr2_3b_int8_upscale_video` subgraph flattened (ResizeImageMaskNode `resize_type` "scale by multiplier" +
  `resize_type.multiplier`, lanczos → SeedVR2Preprocess → VAEEncodeTiled 512/128/64/8 → [SeedVR2TemporalChunk auto] →
  SeedVR2Conditioning → KSampler 1 step cfg 1 → [SeedVR2TemporalMerge] → VAEDecodeTiled → SeedVR2PostProcessing) →
  ImageScale crop to take × scale on the 8 grid → CreateVideo (take's audio, fps, bit depth) → SaveVideo; samplerNode
  `svSample`; label `NN 名称 · SeedVR2 ×k`; seed fixed or random per job. Finalize adds a take with `post` ("SeedVR2 ×k"),
  `source_take_id`, `base_dims` (source's base or generated size), the source's prompt / seed / sig; it is picked only if
  the source still is. Failure / cancel leave the segment alone. Segments mirror `gen_post` / `gen_base_dims`; staleness
  and export compare `gen_base_dims ?? gen_dims`; export runs at the largest picked size. History tags
  「SeedVR2 ×k · 源 vN」. Data migration `migration:seedvr2-post`: v23 SeedVR2 Refine → off; its takes (`|sv…` sig) →
  post takes (`|r0`, base = generated output size).
- **图片超分 · SeedVR2** (design v25): the image preview's 「超分 · SeedVR2」 card (ready images): model (`SV_OPTS.unet`,
  labelled without `seedvr2/` and `.safetensors`, default 7B int8), 调色 (`SV_OPTS.color`, default lab), ×1.5 / ×2 / ×3 / ×4 (`UP_SCALES`; ones whose output's long side
  exceeds `UP_MAX_SIDE` 8192 are disabled), 原尺寸 → 放大后, 超分 / 超分中… (while a generating resource has
  `meta.upscaleOf` = this image); model, colour and scale in localStorage `h3studio-img-up`. `POST /api/resources/[id]/upscale
  {model, scale, color}` → `submitUpscale`: new `comfy` image `<name>_sv<k>x.png` (`_2`… when taken) in the source's pack with
  the source's prompt and description, `meta {workflow "SeedVR2 超分 · <model>", seed, size, refIds [src], upscaleOf}`, an
  `image` job running `buildImageUpscaleGraph` = video-pc's `utility_seedvr2_7b_int8_upscale_image` subgraph flattened (LoadImage
  → JoinImageWithAlpha → the SeedVR2 chain with VAE tiles 512/128/4096/8, no temporal chunks → ImageScale lanczos crop to
  source × k on the 8 grid → SaveImage; the workflow's ×1 + JWImageResizeByLongerSide 2048 tail is not used, the
  multiplier is the design's) with a new random seed per run (the workflow randomises) and euler / simple / denoise 1. Resource lists put an upscale right after its
  source (newest first, recursively; `besideSources`).
- **Global vs. segment pictures**: a 全局主体's image cannot also be a segment reference (pick toast,
  `PATCH /api/segments/[id]` 400 「同一图片不能既是全局主体又是片段素材」); adding a subject whose image is already a
  引用 segment's reference moves it out of the references, its @N following it to the subject. The resource panel marks
  subject images as in use. Both kinds are insertable (@N) and treated alike by AI 改写, which always
  sends text: before the rewrite, each picture with no text (resource 图片描述 empty, and for a subject also its copy
  empty) is described once by AI 识图 (in parallel, same model) and saved on the resource; an empty subject copy then
  takes the resource's (「与资源包描述一致」). Images are therefore sent at most once, the wording is shared by every
  segment, and the text stays editable. 改写提示 notes each generated description; a picture that cannot be described
  is rewritten by file name with a warning. AI 识图 describes scenes (layout, landmarks) as well as characters / props.
- **H3 full-reference format** (MiniMax H3 Prompt-Writer guide `VIDEO_PROMPT_WRITING_GUIDE_ref_en.md`): AI 改写 in
  引用 mode writes `subject_definitions` as "<Subject N> is the … in <Picture N>, with …" lines (no colon after the
  label, no file names; segment reference images become further subjects), a `summary` starting with a task-type
  prefix such as `[reference generation]`, `retention_analysis` lines "<Subject N> (appears in [Shot 1]):
  fully_preserved - …" with the fixed markers, and a style opening before `[Shot 1]`. `checkReferenceFormat` sends
  wrong definition / retention lines or undefined `<Subject N>` back once; a missing summary prefix is added, and
  "N/A …" music becomes "N/A". AI 识图 descriptions are one comma-separated phrase; colons become commas.
- **LIVE colors** (design v22): the segment and resource LIVE views use one fixed dark palette (`ui/live.ts`: stage
  #1c2b3a, text #b9cde0, placeholder #3d5a78, bars rgba(10,14,20,.72), dot / progress #8fb3d6) in both themes.
- **AI 改写 dialog** (design v21): the prompt field shows 原始 / 改写 tabs once a rewrite exists or is running (a dot
  marks the one generation uses); the 改写 tab edits the rewrite in place and carries 改写提示 + 清除; @N chips show only on
  原始. 生成使用 sends `PATCH {rewriteUse}`. 「AI 改写」 opens a 1080px dialog: 原始提示词 and 改写结果 side by side, model
  select, 改写 / 重新改写, 复制改写指令 and 采用改写结果. 复制改写指令 is `GET /api/segments/[id]/rewrite` →
  `{instruction}`: the same rules and JSON input the model gets (no LLM call, pictures without text listed for the user
  to attach), asking for plain `字段名:` sections instead of JSON. A result typed or pasted into 改写结果 is saved with
  `PATCH {rewriteText}`, which creates `{model:"手动", meta:"手动粘贴"}` when there is no rewrite; 采用 sends
  `{rewriteText, rewriteUse:"rw"}`. Both fields merge onto the stored rewrite, so the box's blur-save and 采用 can land in
  either order. 改写 / 复制 wait for the prompt box's blur-save first. The 改写提示 popover is position: fixed (placed
  from the badge's rect) so the editor column and dialog don't clip it.
- **改写稿已过期**: a rewrite spells out each picture it was written for, so with other materials it steers generation
  back to the old ones. `rewrite.inputs` = `rewriteInputs()` (`lib/rewrite-inputs.ts`): the mode plus the 全局主体 images
  and references in @N order (引用) or the first/last frame (首尾帧). Set by AI 改写, by a first paste, and by
  `PATCH {rewriteCurrent:true}` (采用 sends it; so does 仍用当前改写稿); editing the text keeps it. `rewriteChanges()`
  names what changed (模式 / 全局主体 / 片段素材 / 首帧 / 尾帧): the editor shows it beside 生成使用 with 重新改写, the AI 改写
  dialog above 改写结果. Generating with use = rw and a stale rewrite opens 改写稿已过期: 重新改写并生成 / 用原始提示词生成
  (`POST /generate {prompt:"orig"}`, this once) / 仍用当前改写稿. `submitSegment` refuses a stale rewrite without
  `prompt:"orig"` (409), so no client uses one silently. Data migration `migration:rewrite-inputs` records existing
  rewrites against the segment's materials at deploy time.
- **批量删除** (design v20): the pack page has a 选择 mode (click toggles, checkbox + outline, 已选 n / 全选 / 删除 / 完成,
  counted over the visible filtered resources). 删除 asks 「删除 n 个资源？」 with how many segments use them
  (`batchDeleteNote`, including segments that use them as subjects) and calls `POST /api/resources/delete {ids}` →
  `removeResources`, the single-delete path for each id. Deleting a resource or a subject renumbers 引用 prompts' @N.
- **Unified @N** (design v19, replacing v18's #n): in 引用 mode the video's subjects and the segment's references share
  one numbering, subjects first — `@1…@k` subjects, `@k+1…` references. `h3RefPrompt(prompt, kinds, lead, subjects)`
  maps subject `@n` to `<Picture n>` for generation and `<Subject n>` for AI 改写. `PATCH /api/segments/[id]`
  renumbers the prompt (`renumberRefs`, keys from `refKeys`) whenever references change, dropping the tags of removed items,
  unless the patch sets the prompt; adding or deleting a subject renumbers every 引用 prompt of the video. A one-time data migration (`runDataMigrations`, settings key `migration:unified-refs`)
  rewrote older prompts (`#n` → `@n`, old `@n` → `@n+k`). Design v28 folds 点击插入 into the order row under the
  material grid:「输入顺序 · 点击插入」 chips `P{i} @{i}` (subjects accent, references neutral) insert `@i` at the cursor
  (EditableText `insertRef`; from the 改写 tab the editor switches to 原始 and inserts once that box is back). The design
  shows the row only when there are subjects; it is shown whenever a 引用 segment has any input, so segments without
  subjects keep click-to-insert. The tag is always followed by a space with the cursor after it, even before punctuation; tiles show `@N` and 「无描述 · 仅图」 when neither the subject nor its image has a
  description. The segment preview is a fixed 16:9 stage (video letterboxed).
- **改写提示** (design v17): the rewrite's warnings show as a ⚠ n badge in the 改写 tab header with a hover / focus
  popover (改写提示 · n 条), hidden while rewriting. The server prepends a warning for each subject without a
  description (主体 {file} 没有描述，只根据图片保留身份；建议先补充描述。) to the model's own warnings.
- **图片描述** (design v16): `resources.description`; pack cards show it (or 「AI 自动加描述」), the preview edits it.
  `PATCH /api/resources/[id] {description}`, `POST /api/resources/[id]/describe {hint}` — the vision call sends the
  box's current text as `requirements`. Subjects have no own name any more: they show their image's file name, copy
  the image description when added, and `POST /api/subjects/[id]/describe {hint}` rewrites only the video's copy
  (`恢复资源描述` = PATCH it back). AI 改写 gets subjects as `{tag, picture, file, description}` and prefers
  `description` for reference images too.
- **全局主体 / subjects** (design v15, v27): `subjects(id, video_id, res_id → resources cascade, position, name,
  description)`. Design v27 drops per-segment ticks: every 引用 segment uses all of its video's subjects in `position`
  order (`segmentSubjects` / `segSubjects`), fixed as `@1…@N`; the editor's subject chips all show their `@N` and open
  the 管理 dialog (hint「所有引用片段自动使用 · 按主体顺序固定为 @1…@N，片段素材接在其后；仅在「管理」中增删」). The
  dialog labels each subject「@i · 全部 n 个引用片段」, toasts「已添加主体 @N · 所有引用片段自动使用」/「已移除主体 · 引用片段编号已重排」,
  and `POST /api/videos/[id]/subjects` refuses a subject that would give any 引用 segment more than 6 inputs
  (「有引用片段将超过 9 个引用（MiniMax H3 上限），请先减少其片段素材」). `segments.subj` (the old ticks) is no longer read or written; the
  data migration `migration:all-subjects` renumbered 引用 prompts from the ticked order to all subjects, moved subject
  images out of segment references, and cleared it. In 引用 mode the subjects' images are uploaded first (`subj0…`) as
  Picture 1…k and the segment's `@n` shift after them (`h3RefPrompt(prompt, kinds, lead)`); subjects + refs ≤ 9
  (editor, `PATCH /api/segments/[id]`, adding a subject, generation). AI 改写 receives them as `subjects` (`<Subject N>` from `<Picture N>`) ahead of the segment's
  references. `POST /api/videos/[id]/subjects {resId}`, `PATCH|DELETE /api/subjects/[id]`, and
  `POST /api/subjects/[id]/describe` (AI 识图: the rewrite model gets the image as a ≤ 768 px JPEG data URL and returns
  identity notes; a text-only model's error is shown).
- **历史片段 / takes** (design v11): `segment_takes` keeps every successful generation (file, thumb, the prompt
  actually used, mode, model, duration, gen ratio/res/dims/sig, seed, time; job meta carries prompt/seed/mode/model/
  duration from submit so later edits don't leak in). Finalize appends a take and picks it instead of deleting the
  previous output. `segments.take_id` is the picked take and the segment's output columns are its copy, so export,
  Motion chaining and stale checks are unchanged; `POST /api/segments/[id]/take {takeId}` picks another one (clears a
  re-roll error). Migration 0005 turns each existing output into v1. Deleting a segment removes every take's files.
  实际发送: submit also keeps the conditioning node's prompt (job meta `sentPrompt` → `segment_takes.sent_prompt`,
  migration 0009; a 后处理 take copies its source's). The take view lists it under the prompt, with a copy button,
  when it differs from the prompt as written (`takeSentPrompt`); takes from before have none.
- **Live preview / 人脸修复** (design v8): the first-pass sampling model is wrapped in KJNodes `ModelPreviewOverrideKJ`
  (taeh3 tiny VAE, 512 px; `preview_frames` 1024 = the whole take at 24 fps, since taeh3 decodes either the whole clip
  or only a prefix; Refine's pass is not wrapped. Emits `kj_preview_override` to our client_id with no prompt id, so the
  tracker attributes it to the prompt it saw `execution_start` — or, after a mid-run reconnect, `progress` — for). The
  segment LIVE view fetches each step's clip into a blob URL and resumes at the previous clip's playhead. A failed
  WebSocket handshake (Node fires only `error`) or one pending over 15 s makes the tracker reconnect. `GET /api/jobs/[id]/preview` serves the latest
  bytes; `/api/state` jobs carry `preview {mime,w,h,step,total,at}`. `segments.face_fix` adds `H3VFaceRefine`
  (custom node `h3v_face_refine` on video-pc wrapping ComfyUI_MiniMaxH3_Director/director/face_refine with Director
  defaults except canvas `auto_capped_768` (face-sized, 512–768, instead of a fixed 768²) and the Fast model's own step count (4 on the 4-step ones, 10 on beta6)
  (480×480 × 124 frames on ErosMax: face pass 52 s → 16 s); detector `models/ultralytics/bbox/face_yolov8m.pt`) on the delivered frames after trim, with the base
  model, ref images, seam fade 12 when Motion pinned a context; no-face clips pass through.
- **Run-mode video rows**: one per tier × mode, 9 in all, so each workflow can be tuned separately — `vid_text` /
  `vid_frames` / `vid_ref` (标准), `vid_turbo_text` / `vid_turbo_frames` / `vid_turbo_ref` (Turbo, same INT8 / W6A8 choices),
  `vid_fast` / `vid_fast_frames` / `vid_fast_ref` (Fast base models); `videoCap(mode, model)` picks the row for both
  generation and the workflow name. `migration:video-rows` fills each new row once from the row it was split from (Turbo
  from 标准 of its mode, Fast 首尾帧 / 引用 from `vid_fast`).
- **Fast base model** (the three Fast rows above): default `fast-erosmax6` =
  `h3ErosMax_beta6` as in video-pc `h3director.json` (its `10Eros_Max_h3_8stepTURBO_beta6_int8`): `UNETLoader →
  BlockSparseAttention {selection:"vsa", selection.keep_percent:10, start 0.2, end 1, min_tokens 12288, extra_tokens 256,
  sink_conditioning exact_kv_and_rows} → ModelAttentionBackend {comfy kitchen attention} → MiniMaxH3SigmaShift 10/3`, then
  `BasicScheduler` simple 10 steps on the shifted model + lcm, CFG 1 (Director core_sampling; sampling tuned from the
  workflow's 8 steps / shift 12 to the Director 高级采样 values the user settled on). Alternatives: the fused model
  above, or `h3ErosMax_beta4` via `UNETLoader → ModelAttentionBackend {pytorch attention}`, 4 steps euler (MiniMax_Extender.json).
  Data migration `migration:fast-erosmax6` moves a saved `vid_fast` choice to beta6 once. Standard/Turbo are unaffected.
  Experimental `fast-erosmax6-r2vsa` (Kablex/ComfyUI-Ref2VA-VSA at 323a0a5): `UNETLoader(h3ErosMax_beta6_r2vsa) →
  Ref2VAVSAGatePatch {gate_file minimaxh3/fasth3_vsa_gate.safetensors, sparsity 0.9} → MiniMaxH3SigmaShift 10/3`, same
  sampling. beta6 has no `to_gate_compress`; the node transplants the 50 FastH3 VSA gates and runs its own tile-64 Sol/VSA
  attention (text / reference / guide rows dense, video top-k), so it cannot stack with BlockSparseAttention or
  ModelAttentionBackend. It `setattr`s the gates on the model it patches, hence a hard-linked second file name so the plain
  beta6 row keeps its own (gate-free) cached model; the cost is a second copy in RAM when both rows are used. Measured
  on video-pc (720P 5 s 引用, same seed): ~65 s sampling like plain beta6 (0.75: ~73 s), reference attire kept on both
  seeds where plain beta6 lost it; Motion, 首尾帧, Refine and face fix all run through it. On 文生 / 首尾帧 (two seeds
  each) it was not better: 5–8% slower in ComfyUI execution time (text 73 → 77 s, frames 79–80 → 84–87 s), brighter
  than the asked-for rainy night in text, a stronger push-in and warmer skin in frames, so it is meant for the 引用 row.
- **References** (design v28): ≤ 9 total (`MAX_REFS`, the node's `ref_images` autogrow max; toast / 400
  「MiniMax H3 最多 9 个引用（全局主体 + 片段素材）」, counter「含主体共 n/9」 under the grid), ≤ 3 videos, ≤ 3 audios. Images → `ref_images.ref_image_i`,
  videos → `LoadVideo → GetVideoComponents → ref_videos.ref_video_i`, audios → `LoadAudio →
  ref_audios.ref_audio_i`. Prompt mapping (`lib/prompt-tags.ts`): the design's `@n` (1-based over the
  ordered refs list; a full-width `＠` and full-width digits from a Chinese input method count too, in
  renumbering as well) → `<Picture k>` / `<Video k>` / `<Audio k>` numbered per type; the standard/turbo
  graph keeps the `使用 … 作为引用素材` prefix from `referenceConditioning`.
- **Qwen Image 2.1** (`qwen-image.ts`, unchanged recipe: 25 steps, cfg 1, euler/simple,
  `QwenImage21Cache` with refs): t2i (0 refs) and 引用编辑 (1–3 refs, `@n` → `<imagen>`). Count N →
  N jobs with seeds `seed, seed+1, …` (random if empty). Size: preset ratio × MP (1 / 2 / 2.4) or custom
  ratio × MP (0.5–2.4), `w = round(sqrt(px·a/b)/32)·32`; 跟随原图 uses @1's aspect at 2.4 MP max.
- **FaceSwap** (`headswap.ts`, 功能 page, mirrors video-pc `user/default/workflows/headswap.json`):
  `TextEncodeQwenImage21` (resolution 0) with Body as `images.image_1` and Face as `images.image_2`,
  the fixed `head_swap:` prompt, Qwen 2.1 BF16 (or INT8) → `p_qwen_image_2.1_8step_v0.1` →
  `bfs_head_v1.1_qwen_2.1` (both strength 1) → `QwenImage21Cache` → KSampler 8 steps, cfg 1,
  `deis_2m`/simple. Body is `ImageResizeKJv2 crop` to the output canvas, Face `ImageResizeKJv2 resize`
  into it; the canvas uses the image-size rules above with Body as the 跟随 source. One job of kind
  `image`; the result `FaceSwap_<body name>.png` lands in the 存入资源包 pick (default: Body's pack). Rejected when the `tools`
  feature is hidden in the current run mode.
- **TTS** (`tts.ts`, FishS2 `FishS2MultiSpeakerTTS`, model `s2-pro-fp8 (auto download)`):
  script lines `[alias] 台词` (`lib/tts-script.ts`; untagged lines → first selected voice) → speaker
  slots, each role's reference audio uploaded + reference text; single speaker duplicated into
  `speaker_2` (node requires ≥ 2). Speed 0.8× / 1.2× applied locally with `ffmpeg -af atempo` after
  download. Language hint: `zh` if the voice lang starts with 中文, `en` for English, else `auto`.

## 7. Prompt rewrite (`lib/rewrite.ts`, `lib/llm.ts`)

Port `VIDEO_REWRITE_SYSTEM`, the section schema and validation from `web/src/lib/video-prompt-rewrite.ts`.
Mode mapping text→`t2v`, frames→`keyframes`, ref→`reference`; references listed with names and types
so tags match section 6. The LLM call is OpenAI-compatible `POST {endpoint}/chat/completions` with the
selected settings model (`response_format: json_object`, 90 s timeout). Runtime fetches are
direct (no proxy) — the `proxy` wrapper is only for package installs. Sections are joined into the final prompt text in field
order with blank lines. Result stored in `segments.rewrite`; if `autoUseRw`, `use` flips to `rw`.

衔接 (Motion): a segment that pins the previous one (`repo.continuedSegment`: Motion on, not the first) gets
`continuation {previousPrompt, previousEnding, pinnedSeconds, holdUntil}` — the body of the previous segment's picked take's
sent prompt (else its effective prompt), that body's last [Shot N] (`closingShot`), context / 24 and that + 2 s. Rule 11:
[Shot 1] holds the previous closing framing (same camera, size, composition, positions) with small natural motion and no
new dialogue until holdUntil; new setups via [Shot 2] At ≥ holdUntil; At times count from the pinned head and must stay
< duration + pinnedSeconds; looks follow previousPrompt; tags in either belong to the previous segment and are not copied;
reference summaries gain `video continuation` (added when missing); keyframes drop the first-frame anchor. Validation
asks the model again when the first cut is earlier than holdUntil. Why: 9/17 connected production takes hard-cut within
frames 1–9 (0/45 unconnected) because [Shot 1] opened new content right after the pinned tail (Motion Context README:
"the airlock"). `rewriteInputs(seg, subjects, continues)` records `cont: true`, so connecting or not makes a rewrite
stale (「衔接」).

## 8. Export (`lib/export.ts`)

Selected `done` segments in user order, all with `gen_dims` = video dims (else blocked).
- 无: `concat` filter (video + audio), always re-encoded so output params are uniform.
- 淡入淡出 / 闪白: filtergraph chain of `xfade=transition=fade|fadewhite:duration=0.5:offset=…` for
  video and `acrossfade=d=0.5` for audio (silent track synthesized with `anullsrc` for clips without
  audio); libx264 crf 18, aac, `+faststart`.
- Progress from `-progress pipe:1` (`out_time_ms` / expected total). Output
  `data/exports/<video name>_<timestamp>.mp4`, downloadable via `/api/files`.

## 9. API (Route Handlers, JSON unless noted)

- `GET /api/state` — everything the UI renders: settings (masked), packs, resources, voices, videos
  (+ links), segments, active jobs with queue positions, exports in progress, comfy status.
  Client polls every 1 s while any job/export is active, else every 5 s.
- `PUT /api/settings`, `POST /api/settings/test-comfy {url}` → `{ok, latencyMs, error}`.
- Uploads are two-step so large files stream to disk without multipart parsing:
  `POST /api/uploads?filename=<name>` (raw body, ≤ 500 MB, png/jpg/jpeg/webp, mp4/mov/webm, wav/mp3/m4a/flac)
  → `{ uploadId, kind, filename }` staged in `data/tmp/`; the commit endpoints below move it into place.
- Packs: `POST /api/packs`, `PATCH|DELETE /api/packs/[id]`, `POST /api/packs/[id]/resources {uploads:[{uploadId, filename}]}`.
- Resources: `DELETE /api/resources/[id]`.
- Files: `GET|HEAD /api/files/[...path]` under `data/` only (path-escape guard, Range support,
  `?dl=1` download with the resource's display name).
- Generation: `POST /api/generate/image {packId, workflow t2i|edit, refs, prompt, count, size, seed}`,
  `POST /api/generate/tts {packId, voiceIds, script, speed}`,
  `POST /api/segments/[id]/generate`, `POST /api/tools/faceswap {faceId, bodyId, packId?, size, seed?}` → `{resource}`.
- Voices: `POST /api/voices {uploadId, filename, name, text}` (any length; ffprobe only checks it is readable audio),
  `DELETE /api/voices/[id]`.
- Videos/segments: `POST /api/videos`, `PATCH|DELETE /api/videos/[id]`
  (name, ratio, res, packIds), `POST /api/videos/[id]/segments`, `PATCH|DELETE /api/segments/[id]`,
  `POST /api/segments/[id]/rewrite {model}`.
- Queue: `POST /api/queue/cancel {jobId | all:true}`.
- Export: `POST /api/videos/[id]/export {segmentIds, transition}` → `{exportId}`; progress via
  `/api/state`.

All inputs validated with zod; errors return `{error}` with 400/404/409/503 and surface as toasts.

## 10. Error handling

- ComfyUI unreachable: header 未连接; generate endpoints return 503「ComfyUI 未连接」; tracker keeps
  retrying the WebSocket.
- Generation failure: job + target store ComfyUI's message; segment preview shows it with 重试.
- Upload validation (type, size, voice duration) returns readable Chinese messages.
- LLM failure (no model configured, key missing, timeout, invalid JSON after one repair attempt):
  toast with the reason; original prompt untouched. Each call gives up after 90 s, including a reply still
  pending after the headers (DeepSeek under load answers 200 and then only sends blank lines):
  「改写模型 X 90 秒内没有返回结果（服务繁忙时会一直排队），请稍后重试或换一个模型」.
- Export failure: ffmpeg stderr tail stored on the export row and shown in the dialog.
- Debug log (`H3V_DEBUG=1`, `pnpm dev:debug`; off by default): `lib/log.ts` `dlog(scope, msg)` prints one
  timestamped stdout line per event: `comfy` (every ComfyUI call with status and time, idle `/queue` /
  `/system_stats` polls only on failure; uploads; queued / rejected prompts), `job` (queued with inputs and the
  sent prompt, outputs, download retries, terminal transition with total time), `ws` (socket connected / lost
  with retry delay; per job execution_start, executing node, sampler steps, execution_error), `llm` (model, host,
  message / image count, status, time, reply; never the key), `api` (4xx / 503 answers with their message).
  Each queued workflow is saved as API JSON under `data/debug/workflows/`. Dev also forwards all browser console
  output to the terminal (`logging.browserToTerminal`).

## 11. Testing

- Unit (vitest): graph builders for every mode × model (node wiring, model files, steps,
  frame count, ImageScale fit/crop, ref limits); `dims`, image-size math, `@n` tag mapping, TTS
  script parsing; rewrite validation; ffmpeg export argument builder; settings key masking.
- API: route handlers against a temp SQLite + temp data dir, ComfyUI client mocked.
- Live smoke (`scripts/smoke.mjs`, run once against video-pc): 5 s Fast t2v at 720P (+ export), 5 s Turbo
  frames at custom 0.40 MP 9:16, Qwen t2i 1 MP, 1-line TTS — each downloaded and probed (5 s is the minimum segment length).
- Browser pass of the main flow (create pack → upload → AI image → video → segment → generate →
  export) with screenshots.

## 12. Risks

- Next.js dev HMR can re-instantiate modules; the tracker lives on `globalThis` to stay singleton.
- FishS2 first run may auto-download the model on video-pc (slow first TTS).
