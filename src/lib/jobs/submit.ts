import fs from "node:fs";
import { z } from "zod";
import { comfyClient, type ComfyClient } from "../comfy/client";
import { beforeQueue, releaseAfter } from "../comfy/memory";
import { ensureTracker } from "../comfy/tracker";
import { PACE_TEMPO } from "../dialogue";
import { dimsLabel, genDims, parseDims } from "../dims";
import { dataPath, extOf, sweepDirs, VOICE_DESIGN_DIR } from "../files";
import { UserError } from "../http";
import { newId, randomSeed } from "../ids";
import { imageSize, ImageSizeSpecSchema, size } from "../image-size";
import { imageWorkflowLabel, TTS_LABEL, VOICE_DESIGN_LABEL } from "../labels";
import { h3RefPrompt, qwenRefPrompt, type RefKind } from "../prompt-tags";
import { reserveQuota } from "../quota";
import * as repo from "../repo";
import { featureOn, recipeFor, segmentWorkflowName, videoCap } from "../recipes";
import { parseScript } from "../tts-script";
import type { Emotion, Job, Pace, Pack, Resource, Segment } from "../types";
import { connects, DEF_SV, finalDims, postSizeLevel, refineCanvas, scaleDims, segSig, SV_OPTS, svModelLabel, UP_MAX_SIDE, UP_SCALES, upscaleFits, type RtxPostCfg, type SeedVR2Cfg } from "../video-settings";
import { buildSegmentGraph, type MotionArgs } from "../workflows/h3";
import { buildRtxPostGraph } from "../workflows/rtx";
import { buildHeadSwap } from "../workflows/headswap";
import { buildKrea2Image } from "../workflows/krea2";
import { buildMossImage } from "../workflows/moss";
import { buildFrameGenGraph } from "../workflows/vfi";
import { buildQwenImage } from "../workflows/qwen-image";
import { buildImageUpscaleGraph, buildPostGraph } from "../workflows/seedvr2";
import { checkRefs, MAX_REFS, type RefInputs } from "../workflows/reference-inputs";
import { buildDialogueMing, type TtsRole } from "../workflows/tts";
import { buildVoiceDesign } from "../workflows/voice-design";
import type { Graph } from "../workflows/types";

/** Uploads inputs under job-unique remote names so cleanup of one job never touches another's inputs. */
class Uploader {
  readonly names: string[] = [];
  constructor(private client: ComfyClient, private jobId: string) {}
  async put(file: string, slot: string): Promise<string> {
    const remote = await this.client.upload(dataPath(file), `h3v_${this.jobId}_${slot}${extOf(file)}`);
    this.names.push(remote);
    return remote;
  }
  async discard(): Promise<void> {
    await this.client.cleanup(this.names.map((filename) => ({ type: "input", subfolder: "", filename })));
  }
}

function ready(id: string | null | undefined, label: string): Resource & { file: string } {
  const r = id ? repo.getResource(id) : undefined;
  if (!r || r.status !== "ready" || !r.file) throw new UserError(`${label}不可用或仍在生成中`);
  return r as Resource & { file: string };
}

/**
 * The take Motion pins: the one the previous segment uses, unless 插帧 made it 48 fps; H3 runs at 24 fps, so then the
 * 24 fps take it was made from (its upscales keep the frame rate, so the nearest one up the chain).
 */
function motionFile(prev: Segment): string {
  let t = prev.genFps && prev.genFps !== 24 && prev.takeId ? repo.getTake(prev.takeId) : undefined;
  while (t && t.fps !== 24 && t.sourceTakeId) t = repo.getTake(t.sourceTakeId);
  return t && t.fps === 24 ? t.file : prev.outputFile!;
}

function build<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    throw new UserError((e as Error).message);
  }
}

const queueing = ((globalThis as unknown as { __h3vQueueing?: Map<string, Promise<unknown>> }).__h3vQueueing ??= new Map());

/** Runs `fn` after the previous one for the same ComfyUI has finished. */
function oneAtATime<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (queueing.get(key) ?? Promise.resolve()).catch(() => undefined).then(fn);
  queueing.set(key, run);
  return run;
}

/** Queues the graph, with a memory free in front of it on a model switch; one server's free and job go in as a pair. */
async function queue(client: ComfyClient, up: Uploader, graph: Graph): Promise<string> {
  try {
    return await oneAtATime(client.base, async () => {
      await beforeQueue(client, graph.workflow);
      return client.queuePrompt(graph.workflow, repo.getClientId());
    });
  } catch (e) {
    await up.discard();
    throw e;
  }
}

/** `prompt: "orig"` generates once with the original prompt (用原始提示词生成) instead of the chosen rewrite. */
export type SubmitOpts = { prompt?: "orig" };

/**
 * Queues one generation of the segment with what it says now, as ComfyUI queues a prompt: also while earlier ones are
 * still queued or running (each that finishes becomes a take).
 */
export async function submitSegment(segmentId: string, client: ComfyClient = comfyClient(), opts: SubmitOpts = {}): Promise<Job> {
  const seg = repo.getSegment(segmentId);
  if (!seg) throw new UserError("片段不存在", 404);
  const video = repo.getVideo(seg.videoId)!;
  // A hidden AI 改写 module is a disabled one: generation falls back to the original prompt.
  const useRewrite = opts.prompt !== "orig" && seg.rewrite?.use === "rw" && !!seg.rewrite.text.trim() && featureOn(repo.currentConfig(), "rewrite");
  // The rewrite spells out the pictures it was written for: with other materials it would steer generation to the old ones.
  if (useRewrite && seg.rewrite!.inputs && seg.rewrite!.inputs !== repo.segmentRewriteInputs(seg)) {
    throw new UserError("素材已变更，AI 改写稿已过期：请重新改写，或选择用原始提示词生成 / 仍用当前改写稿", 409);
  }
  const prompt = useRewrite ? seg.rewrite!.text : seg.prompt;
  if (seg.mode === "text" && !prompt.trim()) throw new UserError("请先填写提示词");
  // 全局主体 (design v15, v27): all of the video's subjects' images come first as Picture 1…k, then the segment's own refs.
  const subjRes = repo.segmentSubjects(seg).map((s) => ready(s.resId, `主体「${s.name}」`));
  const refRes = seg.mode === "ref" ? seg.refs.map((id, i) => ready(id, `引用素材 @${i + 1} `)) : [];
  // 音色 are voices to clone, not material (the reference pickers leave them out); a dialogue's audio is the reference.
  if (refRes.some((r) => r.type === "voice")) throw new UserError("音色不能作为引用素材，请改用合成的对白音频");
  if (seg.mode === "ref") {
    const ids = (t: string) => refRes.filter((r) => r.type === t).map((r) => r.id);
    build(() => checkRefs({ images: [...subjRes.map((r) => r.id), ...ids("image")], videos: ids("video"), audios: ids("audio") }));
  }
  // 对白 · TTS: 文生 / 首尾帧 anchor the segment's dubbing (引用 has it among its references).
  // 视频原生语音: H3 voices the lines itself, so the dubbing stays out.
  const dub = seg.mode !== "ref" && seg.dlgRes && seg.voiceSrc !== "native" ? repo.getResource(seg.dlgRes) : undefined;
  if (dub && dub.status !== "ready") throw new UserError(dub.status === "generating" ? "对白还在合成中，完成后再生成" : "对白合成失败，请重新合成或删除该音频", 409);
  const release = reserveQuota("video", seg.durationSec, "本片段");
  try {
    const jobId = newId("jb");
    const up = new Uploader(client, jobId);
    const siblings = repo.listSegmentsForVideo(video.id);
    const index = siblings.findIndex((s) => s.id === seg.id);
    // Motion continues the previous segment's finished take; without one there is nothing to pin. One still generating
    // has its take to come, which cannot be queued for yet.
    const prev = connects(seg, index) ? siblings[index - 1] : undefined;
    if (prev?.status === "running") throw new UserError("前一片段还在生成，完成后才能 Motion 衔接；或关闭「Motion 衔接前一片段」", 409);
    const motionSrc = prev?.status === "done" && prev.outputFile ? prev : undefined;
    // 首尾帧: a connected segment opens on the previous take's tail, which takes the first frame's place.
    if (seg.mode === "frames" && !motionSrc && !seg.firstRes) throw new UserError("首尾帧模式需要首帧图片");
    let motion: MotionArgs | undefined;
    let first: string | undefined;
    let last: string | undefined;
    let refs: RefInputs | undefined;
    let dialogue: string | undefined;
    const kinds: RefKind[] = [];
    try {
      if (dub?.file) dialogue = await up.put(dub.file, "dlg");
      if (motionSrc) motion = { video: await up.put(motionFile(motionSrc), "prev"), ctx: video.motion.ctx, actx: video.motion.actx };
      if (seg.mode === "frames") {
        if (!motionSrc) {
          const f = ready(seg.firstRes, "首帧图片");
          if (f.type !== "image") throw new UserError("首帧必须是图片");
          first = await up.put(f.file, "first");
        }
        if (seg.lastRes) last = await up.put(ready(seg.lastRes, "尾帧图片").file, "last");
      }
      if (seg.mode === "ref") {
        refs = { images: [], videos: [], audios: [] };
        for (const [i, r] of subjRes.entries()) refs.images.push(await up.put(r.file, `subj${i}`));
        for (const [i, r] of refRes.entries()) {
          const name = await up.put(r.file, `ref${i}`);
          (r.type === "image" ? refs.images : r.type === "video" ? refs.videos : refs.audios).push(name);
          kinds.push(r.type as RefKind);
        }
      }
    } catch (e) {
      await up.discard();
      throw e;
    }
    const gen = genDims(video.ratio, video.res);
    const final = finalDims(video.ratio, video.res, video.refine);
    const refine = video.refine.on ? { ...refineCanvas(gen, final), steps: video.refine.steps, denoise: video.refine.denoise } : undefined;
    const seed = randomSeed();
    const config = repo.currentConfig();
    // Weights for 标准; weights and a LoRA for Turbo (and Fast 极速); otherwise the base model for Fast.
    const recipe = recipeFor(config, videoCap(seg.mode, seg.model));
    const sampling = { attention: recipe.attention, sparse: recipe.sparse, shift: recipe.shift, steps: recipe.steps, sampler: recipe.sampler };
    const graph = build(() => buildSegmentGraph({
      mode: seg.mode, model: seg.model, prompt: seg.mode === "ref" ? h3RefPrompt(prompt, kinds, subjRes.length) : prompt,
      ...gen, durationSec: seg.durationSec, seed, outputPrefix: `h3v/${jobId}`, first, last, refs,
      outputSize: final, weights: recipe.weights,
      fastModel: recipe.unet ? { unet: recipe.unet, vsaGate: recipe.vsaGate, refPrefix: recipe.refPrefix, ...sampling } : undefined,
      lora: recipe.lora && !recipe.unet ? { file: recipe.lora, base: recipe.base, ...sampling } : undefined,
      motion, refine, preview: true, faceFix: seg.faceFix, sharpen: seg.sharpen, dialogue,
    }));
    const promptId = await queue(client, up, graph);
    const idx = index + 1;
    const job = repo.createJob({
      id: jobId, comfyUrl: client.base, kind: "segment", targetId: seg.id, promptId, status: "queued", samplerNode: graph.samplerNode,
      workflowName: segmentWorkflowName(config, seg.mode, seg.model), label: `${String(idx).padStart(2, "0")} ${seg.name}`,
      whereLabel: video.name, remoteInputs: up.names,
      meta: {
        genRatio: video.ratio, genRes: video.res, genDims: dimsLabel(final), genSig: segSig(video, seg, index), ...(motionSrc ? { motionFrom: motionSrc.id } : {}),
        prompt, sentPrompt: String(graph.workflow.condition.inputs.prompt), seed, mode: seg.mode, model: seg.model, durationSec: seg.durationSec,
      },
    });
    repo.updateSegment(seg.id, { status: "running", stopped: false, error: null, jobId, seed });
    ensureTracker(client.base);
    return job;
  } finally {
    release(); // the job row (if any) now counts instead
  }
}

export const ImageGenSchema = z.object({
  packId: z.string(),
  workflow: z.enum(["t2i", "edit"]),
  model: z.enum(["qwen", "krea", "moss"]).default("qwen"),
  refIds: z.array(z.string()).max(3, "最多选择 3 张参考图").default([]),
  prompt: z.string().trim().min(1, "请填写提示词").max(5000),
  count: z.union([z.literal(1), z.literal(2), z.literal(4)]),
  size: ImageSizeSpecSchema,
  seed: z.number().int().min(1).max(2 ** 31 - 8).optional(),
});
export type ImageGenInput = z.input<typeof ImageGenSchema>;

export async function submitImages(raw: ImageGenInput, client: ComfyClient = comfyClient()): Promise<Resource[]> {
  const input = ImageGenSchema.parse(raw);
  const pack = repo.getPack(input.packId);
  if (!pack) throw new UserError("资源包不存在", 404);
  const refIds = input.refIds ?? [];
  const refs = refIds.map((id, i) => ready(id, `参考图 @${i + 1} `));
  if (input.workflow === "edit" && !refs.length) throw new UserError("引用编辑需要至少一张参考图");
  if (refs.some((r) => r.type !== "image")) throw new UserError("参考素材必须是图片");
  const release = reserveQuota("image", input.count, "本次");
  try {
    const src = refs[0]?.width && refs[0]?.height ? { width: refs[0].width, height: refs[0].height } : undefined;
    const dims = build(() => imageSize(input.size, src));
    const prompt = qwenRefPrompt(input.prompt, refs.length);
    const seed0 = input.seed ?? randomSeed();
    const config = repo.currentConfig();
    const asked = input.model ?? "qwen";
    // Reference edit is Qwen's; a text-to-image model whose module is switched off falls back to Qwen.
    const model = input.workflow === "edit" || (asked !== "qwen" && !featureOn(config, asked)) ? "qwen" : asked;
    const recipe = recipeFor(config, input.workflow === "edit" ? "img_edit" : `img_t2i_${model}`);
    const label = `${imageWorkflowLabel(input.workflow, model)} · ${recipe.short}`;
    const out: Resource[] = [];
    for (let i = 0; i < input.count; i++) {
      const jobId = newId("jb");
      const seq = String(repo.nextResourceSeq(pack.id)).padStart(2, "0");
      const res = repo.createResource({
        packId: pack.id, type: "image", source: "comfy", name: `${input.workflow === "edit" ? "编辑" : "生成"}_${seq}.png`, status: "generating", jobId,
        meta: { workflow: label, prompt: input.prompt, seed: seed0 + i, size: dimsLabel(dims), refIds },
      });
      const up = new Uploader(client, jobId);
      try {
        const names: string[] = [];
        for (const [k, r] of refs.entries()) names.push(await up.put(r.file, `ref${k}`));
        const graph = build(() => model === "krea"
          ? buildKrea2Image({ prompt, ...dims, seed: seed0 + i, outputPrefix: `h3v/${jobId}`, unet: recipe.unet, lora: recipe.lora, loraStrength: recipe.loraStrength, steps: recipe.steps, sampler: recipe.sampler })
          : model === "moss"
            ? buildMossImage({ prompt, ...dims, seed: seed0 + i, outputPrefix: `h3v/${jobId}`, steps: recipe.steps, cfg: recipe.cfg, lora: recipe.lora, clip: recipe.clip })
            : buildQwenImage({ prompt, ...dims, seed: seed0 + i, outputPrefix: `h3v/${jobId}`, referenceImageNames: names, steps: recipe.steps }));
        const promptId = await queue(client, up, graph);
        repo.createJob({ id: jobId, comfyUrl: client.base, kind: "image", targetId: res.id, promptId, status: "queued", samplerNode: graph.samplerNode, workflowName: label, label: res.name, whereLabel: pack.name, remoteInputs: up.names, meta: {} });
        out.push(res);
      } catch (e) {
        repo.deleteResource(res.id);
        throw e;
      }
    }
    ensureTracker(client.base);
    return out;
  } finally {
    release(); // the job row (if any) now counts instead
  }
}

export const FaceSwapSchema = z.object({
  faceId: z.string(),
  bodyId: z.string(),
  /** 存入资源包; defaults to the Body's pack. */
  packId: z.string().nullish(),
  size: ImageSizeSpecSchema.default(size({ ratio: "src", mp: 2 })),
  seed: z.number().int().min(1).max(2 ** 31 - 8).optional(),
});
export type FaceSwapInput = z.input<typeof FaceSwapSchema>;

/** 功能 · FaceSwap (headswap.json): Face's head onto Body; the result is a new image in the chosen pack (default: Body's). */
export async function submitFaceSwap(raw: FaceSwapInput, client: ComfyClient = comfyClient()): Promise<Resource> {
  const input = FaceSwapSchema.parse(raw);
  const config = repo.currentConfig();
  if (!featureOn(config, "tools")) throw new UserError("你的配置未开启「功能」分页");
  if (input.faceId === input.bodyId) throw new UserError("Face 与 Body 需为不同图片");
  const face = ready(input.faceId, "Face 图片");
  const body = ready(input.bodyId, "Body 图片");
  if (face.type !== "image" || body.type !== "image") throw new UserError("Face / Body 必须是图片");
  const pack = repo.getPack(input.packId || body.packId);
  if (!pack) throw new UserError("资源包不存在", 404);
  const release = reserveQuota("image", 1, "本次");
  try {
    const dims = build(() => imageSize(input.size, body.width && body.height ? { width: body.width, height: body.height } : undefined));
    const recipe = recipeFor(config, "faceswap");
    const label = `FaceSwap · ${recipe.short}`;
    const seed = input.seed ?? randomSeed();
    const jobId = newId("jb");
    const res = repo.createResource({
      packId: pack.id, type: "image", source: "comfy", name: `FaceSwap_${body.name.replace(/\.[^.]+$/, "")}.png`, status: "generating", jobId,
      meta: { workflow: label, prompt: `Face：${face.name} → Body：${body.name}`, seed, size: dimsLabel(dims), refIds: [face.id, body.id] },
    });
    const up = new Uploader(client, jobId);
    try {
      const bodyImage = await up.put(body.file, "body");
      const headImage = await up.put(face.file, "face");
      const graph = build(() => buildHeadSwap({ bodyImage, headImage, ...dims, seed, outputPrefix: `h3v/${jobId}`, unet: recipe.unet }));
      const promptId = await queue(client, up, graph);
      repo.createJob({ id: jobId, comfyUrl: client.base, kind: "image", targetId: res.id, promptId, status: "queued", samplerNode: graph.samplerNode, workflowName: label, label: res.name, whereLabel: pack.name, remoteInputs: up.names, meta: {} });
    } catch (e) {
      repo.deleteResource(res.id);
      throw e;
    }
    ensureTracker(client.base);
    return res;
  } finally {
    release(); // the job row (if any) now counts instead
  }
}

export const UpscaleSchema = z.object({
  model: z.enum(SV_OPTS.unet),
  scale: z.number().refine((k) => (UP_SCALES as readonly number[]).includes(k), `倍数须为 ${UP_SCALES.map((k) => `×${k}`).join(" / ")}`),
  /** color_correction_method of SeedVR2PostProcessing; lab as in utility_seedvr2_7b_int8_upscale_image. */
  color: z.enum(SV_OPTS.color).default("lab"),
});
export type UpscaleInput = z.input<typeof UpscaleSchema> & { resId: string };

/**
 * 图片超分 (design v25): SeedVR2 on a ready image with the chosen model, multiplier and colour correction, otherwise
 * utility_seedvr2_7b_int8_upscale_image's settings (euler / simple, denoise 1, a new random seed each run). The result is
 * a new image `<name>_sv<k>x.png` listed right after the source in its pack, which stays as it is.
 */
export async function submitUpscale(raw: UpscaleInput, client: ComfyClient = comfyClient()): Promise<Resource> {
  const { resId } = raw;
  const input = UpscaleSchema.parse(raw);
  const src = ready(resId, "图片");
  if (src.type !== "image") throw new UserError("只能超分图片");
  if (!src.width || !src.height) throw new UserError("读取不到这张图片的尺寸");
  if (!upscaleFits({ width: src.width, height: src.height }, input.scale)) throw new UserError(`放大后最长边超过 ${UP_MAX_SIDE} 像素，请选更小的倍数`);
  const pack = repo.getPack(src.packId);
  if (!pack) throw new UserError("资源包不存在", 404);
  const release = reserveQuota("image", 1, "本次超分");
  try {
    const out = scaleDims({ width: src.width, height: src.height }, input.scale);
    const label = `SeedVR2 超分 · ${svModelLabel(input.model)}`;
    // Upscaling the same image twice at one multiplier gets _2, _3… rather than two identical names side by side.
    const stem = `${src.name.replace(/\.[^.]+$/, "")}_sv${input.scale}x`;
    const taken = new Set(repo.listPackResources(pack.id).map((r) => r.name));
    let name = `${stem}.png`;
    for (let i = 2; taken.has(name); i++) name = `${stem}_${i}.png`;
    const jobId = newId("jb");
    const seed = randomSeed();
    const res = repo.createResource({
      packId: pack.id, type: "image", source: "comfy", name, status: "generating", jobId, description: src.description,
      meta: { workflow: label, ...(src.meta.prompt ? { prompt: src.meta.prompt } : {}), seed, size: dimsLabel(out), refIds: [src.id], upscaleOf: src.id },
    });
    const up = new Uploader(client, jobId);
    try {
      const image = await up.put(src.file, "src");
      const graph = build(() => buildImageUpscaleGraph({ image, sv: { ...DEF_SV, seed, scale: input.scale, unet: input.model, color: input.color }, ...out, outputPrefix: `h3v/${jobId}` }));
      const promptId = await queue(client, up, graph);
      repo.createJob({ id: jobId, comfyUrl: client.base, kind: "image", targetId: res.id, promptId, status: "queued", samplerNode: graph.samplerNode, workflowName: label, label: res.name, whereLabel: pack.name, remoteInputs: up.names, meta: {} });
    } catch (e) {
      repo.deleteResource(res.id);
      throw e;
    }
    ensureTracker(client.base);
    return res;
  } finally {
    release(); // the job row (if any) now counts instead
  }
}

export const TtsSchema = z.object({
  packId: z.string(),
  voiceIds: z.array(z.string()).min(1, "请至少选择一个音色"),
  script: z.string().max(5000),
  speed: z.union([z.literal(0.8), z.literal(1), z.literal(1.2)]),
});
export type TtsInput = z.infer<typeof TtsSchema>;

export async function submitTts(input: TtsInput, client: ComfyClient = comfyClient()): Promise<Resource> {
  const pack = repo.getPack(input.packId);
  if (!pack) throw new UserError("资源包不存在", 404);
  const voices = input.voiceIds.map((id) => {
    const v = repo.getResource(id);
    if (!v || v.type !== "voice") throw new UserError("音色不存在", 404);
    if (v.status !== "ready" || !v.file || !v.meta.text?.trim()) throw new UserError(`音色「${v.name}」缺少参考语音或逐字文本`);
    return v;
  });
  const { lines, unmatched } = parseScript(input.script, voices);
  if (unmatched.length) throw new UserError(`${unmatched.length} 行未匹配到已选音色（检查 [角色] 名称或勾选对应音色）`);
  if (!lines.length) throw new UserError("台词脚本为空");
  const roleIds = [...new Set(lines.map((l) => l.voiceId))];
  const roleVoices = roleIds.map((id) => voices.find((v) => v.id === id)!);
  const name = `${roleIds.length > 1 ? "对话" : "独白"}_${lines[0].text.slice(0, 6)}`;
  return queueSpeech(pack, roleVoices, lines.map((l) => ({ role: roleIds.indexOf(l.voiceId), who: l.who, text: l.text })), name, input.speed, client);
}

/**
 * One TTS job: the lines spoken by Ming in their roles' 音色 (cloned from each reference clip and transcript) into an
 * audio resource of the pack, generating until the job finishes.
 */
type SpeechLine = { role: number; who: string; text: string; emo?: Emotion; pace?: Pace };
async function queueSpeech(pack: Pack, roleVoices: Resource[], lines: SpeechLine[], name: string, speed: number, client: ComfyClient): Promise<Resource> {
  const jobId = newId("jb");
  const recipe = recipeFor(repo.currentConfig(), "tts");
  const ttsLabel = `${TTS_LABEL} · ${recipe.short}`;
  const voiceIds = roleVoices.map((v) => v.id);
  const res = repo.createResource({
    packId: pack.id, type: "audio", source: "tts", name, status: "generating", jobId,
    meta: { workflow: ttsLabel, voiceIds, voiceNames: roleVoices.map((v) => v.name).join(" / "), text: lines.map((l) => `[${l.who}] ${l.text}`).join("\n"), speed },
  });
  const up = new Uploader(client, jobId);
  try {
    const roles: TtsRole[] = [];
    for (const [i, v] of roleVoices.entries()) roles.push({ refAudio: await up.put(v.file!, `v${i}`), refText: v.meta.text!, lang: v.meta.lang });
    const graph = build(() => buildDialogueMing({ roles, lines, seed: 42, outputPrefix: `h3v/${jobId}` }));
    const promptId = await queue(client, up, graph);
    const tempos = lines.map((l) => PACE_TEMPO[l.pace ?? "正常"]);
    repo.createJob({ id: jobId, comfyUrl: client.base, kind: "tts", targetId: res.id, promptId, status: "queued", samplerNode: graph.samplerNode, workflowName: ttsLabel, label: name, whereLabel: pack.name, remoteInputs: up.names, meta: { voiceIds, speed, tempos } });
  } catch (e) {
    repo.deleteResource(res.id);
    throw e;
  }
  ensureTracker(client.base);
  return res;
}

/**
 * 合成对白 (design 2026-10-24): the segment's lines, each in the 音色 bound to its role for the video, as one audio in the
 * video's first pack. The segment keeps it (dlgRes): 文生 / 首尾帧 generation anchors it as the soundtrack to animate to,
 * and an 引用 segment gets it among its references (in place of the dialogue synthesized before).
 */
export async function submitDialogue(segmentId: string, client: ComfyClient = comfyClient()): Promise<{ resource: Resource; segment: Segment }> {
  const seg = repo.getSegment(segmentId);
  if (!seg) throw new UserError("片段不存在", 404);
  const video = repo.getVideo(seg.videoId)!;
  if (seg.voiceSrc === "native") throw new UserError("这个片段的对白用视频原生语音，由视频模型生成，不需要合成");
  if (!seg.dlg.length) throw new UserError("这个片段还没有对白");
  if (seg.dlg.some((l) => !l.text.trim() || !l.who.trim())) throw new UserError("有空白台词或角色，请补全或删除");
  const roles = [...new Set(seg.dlg.map((l) => l.who.trim()))];
  const voiceOf = (who: string) => {
    const v = video.voiceBind[who] ? repo.getResource(video.voiceBind[who]) : undefined;
    return v?.type === "voice" && v.status === "ready" && v.file && v.meta.text?.trim() ? v : undefined;
  };
  const unbound = roles.filter((r) => !voiceOf(r));
  if (unbound.length) throw new UserError(`「${unbound.join("」「")}」还没有绑定音色，可从音色库选择或 AI 设计`);
  const pack = video.packIds.map((id) => repo.getPack(id)).find((p) => !!p);
  if (!pack) throw new UserError("请先给视频关联资源包，对白音频会存进去");
  const subjects = repo.segmentSubjects(seg).length;
  const reuse = seg.mode === "ref" && !!seg.dlgRes && seg.refs.includes(seg.dlgRes);
  if (seg.mode === "ref" && !reuse && subjects + seg.refs.length >= MAX_REFS) throw new UserError(`引用素材已满 ${MAX_REFS} 个，放不下对白音频`);
  const resource = await queueSpeech(pack, roles.map((r) => voiceOf(r)!), seg.dlg.map((l) => ({ role: roles.indexOf(l.who.trim()), who: l.who.trim(), text: l.text.trim(), emo: l.emo, pace: l.pace })), `对白_${seg.name}`, 1, client);
  const refs = seg.mode !== "ref" ? seg.refs : reuse ? seg.refs.map((id) => (id === seg.dlgRes ? resource.id : id)) : [...seg.refs, resource.id];
  return { resource, segment: repo.updateSegment(seg.id, { dlgRes: resource.id, refs })! };
}

export const VoiceDesignSchema = z.object({
  desc: z.string().trim().min(1, "请先描述想要的音色").max(300),
  text: z.string().trim().min(1, "请填写试听文本").max(200),
  lang: z.enum(["中文普通话", "粤语", "English"]),
});
export type VoiceDesignInput = z.infer<typeof VoiceDesignSchema>;

/**
 * AI 设计音色 (design 2026-10-24): Drama 3 speaks the 试听文本 as three candidate voices from the description. The job is
 * its own target; finalize keeps the candidates on it until one is saved as a 音色 (saveDesignedVoice).
 */
export async function submitVoiceDesign(input: VoiceDesignInput, client: ComfyClient = comfyClient()): Promise<Job> {
  sweepDirs(VOICE_DESIGN_DIR, 24 * 3600_000);
  const jobId = newId("jb");
  const recipe = recipeFor(repo.currentConfig(), "voice_design");
  const label = `${VOICE_DESIGN_LABEL} · ${recipe.short}`;
  const graph = build(() => buildVoiceDesign({ ...input, seed: randomSeed(), outputPrefix: `h3v/${jobId}` }));
  const up = new Uploader(client, jobId);
  const promptId = await queue(client, up, graph);
  // Drama 3 keeps ~39 GB pinned while loaded: designs are rare, so it is released right after its candidates.
  await releaseAfter(client, "AI 设计音色用完 Drama 3");
  const job = repo.createJob({
    id: jobId, comfyUrl: client.base, kind: "voice_design", targetId: jobId, promptId, status: "queued", samplerNode: graph.samplerNode,
    workflowName: label, label: `音色候选 · ${input.desc.slice(0, 12)}`, whereLabel: VOICE_DESIGN_LABEL, remoteInputs: [],
    meta: { voiceDesc: input.desc, voiceText: input.text, voiceLang: input.lang },
  });
  ensureTracker(client.base);
  return job;
}

export type PostUpscale = SeedVR2Cfg | ({ method: "rtx" } & RtxPostCfg);
/** 插帧: RTX frame generation doubling the take's frame rate (24 → 48 fps), after the upscale when there is one. */
export type PostOpts = { interp?: boolean };

/**
 * 后处理 (design v24): one job per chosen segment, upscaling the take it uses for export with SeedVR2 or, with
 * `method: "rtx"`, NVIDIA RTX VFX (seconds, no generated detail), and/or doubling its frame rate (插帧); the result
 * becomes a new take of that segment (finalize). The segment itself stays done and exportable while the job runs.
 * Like any job it can be queued again, and also for a segment generating anew (from the take it uses now).
 */
export async function submitPost(videoId: string, segmentIds: string[], cfg: PostUpscale | null, opts: PostOpts = {}, client: ComfyClient = comfyClient()): Promise<Job[]> {
  const interp = !!opts.interp;
  if (!cfg && !interp) throw new UserError("请至少选择放大或插帧");
  const rtx = cfg && "method" in cfg ? cfg : null;
  const video = repo.getVideo(videoId);
  if (!video) throw new UserError("视频不存在", 404);
  if (!segmentIds.length) throw new UserError("请选择要放大的片段");
  const order = repo.listSegmentsForVideo(videoId);
  const plans = segmentIds.map((id) => {
    const seg = order.find((s) => s.id === id);
    if (!seg) throw new UserError("片段不属于该视频", 400);
    const take = seg.takeId ? repo.getTake(seg.takeId) : undefined;
    const src = parseDims(take?.genDims);
    if (!take || !src) throw new UserError(`片段「${seg.name}」尚未完成`);
    if (!fs.existsSync(dataPath(take.file))) throw new UserError(`片段「${seg.name}」的成片文件不存在`);
    if (interp && take.fps !== 24) throw new UserError(`片段「${seg.name}」的版本已是 ${take.fps} fps，不能再插帧`);
    const out = cfg ? scaleDims(src, cfg.scale) : src;
    if (cfg && postSizeLevel(out) === "over") throw new UserError(`片段「${seg.name}」放大后 ${dimsLabel(out)} 超过 2K（2560×1440 的像素数）上限，请调小倍数`);
    return { seg, take, index: order.indexOf(seg), out };
  });
  const release = reserveQuota("video", plans.reduce((n, p) => n + p.take.durationSec, 0), "本次后处理");
  try {
    const tag = [cfg && `${rtx ? "RTX" : "SeedVR2"} ×${cfg.scale}`, interp && "48fps"].filter(Boolean).join(" · ");
    const jobs: Job[] = [];
    for (const p of plans) {
      const jobId = newId("jb");
      const up = new Uploader(client, jobId);
      let file: string;
      try {
        file = await up.put(p.take.file, "src");
      } catch (e) {
        await up.discard();
        throw e;
      }
      const graph = build(() => {
        const common = { video: file, ...p.out, outputPrefix: `h3v/${jobId}`, interp, fps: p.take.fps };
        if (!cfg) return buildFrameGenGraph(common);
        if (rtx) return buildRtxPostGraph({ ...common, deblur: rtx.deblur });
        const { randSeed, ...sv } = cfg as SeedVR2Cfg;
        return buildPostGraph({ ...common, sv: { ...sv, seed: randSeed ? randomSeed() : sv.seed } });
      });
      const promptId = await queue(client, up, graph);
      jobs.push(repo.createJob({
        id: jobId, comfyUrl: client.base, kind: "post", targetId: p.seg.id, promptId, status: "queued", samplerNode: graph.samplerNode, workflowName: `后处理 · ${tag}`,
        label: `${String(p.index + 1).padStart(2, "0")} ${p.seg.name} · ${tag}`, whereLabel: video.name, remoteInputs: up.names,
        meta: { sourceTakeId: p.take.id, post: tag, genDims: dimsLabel(p.out), durationSec: p.take.durationSec, fps: interp ? p.take.fps * 2 : p.take.fps },
      }));
    }
    ensureTracker(client.base);
    return jobs;
  } finally {
    release(); // the job row (if any) now counts instead
  }
}

