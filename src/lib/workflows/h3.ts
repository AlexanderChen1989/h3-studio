import { h3Length } from "../dims";
import type { SegmentMode, VideoModel } from "../labels";
import { H3 } from "./models";
import { addReferenceInputs, checkRefs, refPrefix, type RefInputs } from "./reference-inputs";
import type { Graph, Link, Workflow } from "./types";

export type AttentionBackend = "pytorch attention" | "comfy kitchen attention";
/** BlockSparseAttention "vsa": each query cube keeps keepPercent of the video cubes between start and end of sampling. */
export type SparseAttention = { keepPercent: number; start: number; end: number };
/** Fast-tier base model, shared by all three segment modes; sampling defaults to 4 steps euler without a sigma shift. */
export type FastModel = {
  unet: string; attention?: AttentionBackend; sparse?: SparseAttention;
  steps?: number; sampler?: string; shift?: { video: number; audio: number };
};

export type SegmentGraphArgs = {
  mode: SegmentMode; model: VideoModel; prompt: string;
  width: number; height: number; durationSec: number; seed: number; outputPrefix: string;
  first?: string; last?: string; refs?: RefInputs;
  /** Standard/Turbo FL2VA/REF2VA quantization; Fast always uses its fused model. */
  weights?: "int8" | "w6a8";
  /** Fast base model; defaults to the fused model. */
  fastModel?: FastModel;
  /** Exact delivery size (multiples of 8); the 32-aligned canvas is center-cropped to it after decode. */
  outputSize?: { width: number; height: number };
  /** Motion · 运动连贯: the previous segment's take (uploaded input) whose tail is pinned at the head. */
  motion?: MotionArgs;
  /** Refine · 精修放大: learned latent upscale to width×height (see refineCanvas) + a low-denoise second pass. */
  refine?: RefineArgs;
  /** Refine · SeedVR2 (design v23): upscale the delivered frames by `scale` instead; exclusive with `refine`. */
  seedvr2?: SeedVR2Args;
  /** Live preview: animated TAEH3 frames each step (KJNodes ModelPreviewOverrideKJ → `kj_preview_override` events). */
  preview?: boolean;
  /** 人脸修复: Director-style face refine on the delivered frames (h3v_face_refine custom node on video-pc). */
  faceFix?: boolean;
};
export type MotionArgs = { video: string; ctx: number; actx: number };
export type RefineArgs = { width: number; height: number; steps: number; denoise: number };
export type SeedVR2Args = {
  scale: number; seed: number; sampler: string; scheduler: string; denoise: number; color: string;
  split: boolean; overlap: number; unet: string; vae: string;
};

function validate(a: SegmentGraphArgs): void {
  if (!Number.isInteger(a.durationSec) || a.durationSec < 5 || a.durationSec > 15) throw new Error("时长须为 5–15 秒的整数");
  if (a.width % 32 || a.height % 32) throw new Error("H3 生成尺寸须为 32 的倍数");
  if (a.mode === "text" && !a.prompt.trim()) throw new Error("请先填写提示词");
  if (a.mode === "frames" && !a.first) throw new Error("首尾帧模式需要首帧图片");
  if (a.mode === "ref") checkRefs(a.refs ?? { images: [], videos: [], audios: [] });
  if (a.refine && (a.refine.width % 32 || a.refine.height % 32)) throw new Error("Refine 尺寸须为 32 的倍数");
  if (a.refine && a.seedvr2) throw new Error("Refine 只能选 Latent 或 SeedVR2 其中一种");
}

function fitFrame(wf: Workflow, id: string, image: string, width: number, height: number, fit = `${id}_fit`): Link {
  wf[id] = { class_type: "LoadImage", inputs: { image } };
  wf[fit] = { class_type: "ImageScale", inputs: { image: [id, 0], width, height, upscale_method: "bilinear", crop: "center" } };
  return [fit, 0];
}

function commonTail(wf: Workflow, a: SegmentGraphArgs): void {
  wf.clip = { class_type: "CLIPLoader", inputs: { clip_name: H3.textEncoder, type: "minimax", device: "default" } };
  wf.vae = { class_type: "VAELoader", inputs: { vae_name: H3.videoVae } };
  wf.audioVae = { class_type: "VAELoader", inputs: { vae_name: H3.audioVae } };
  wf.noise = { class_type: "RandomNoise", inputs: { noise_seed: a.seed } };
  wf.sample = { class_type: "SamplerCustomAdvanced", inputs: { noise: ["noise", 0], guider: ["guider", 0], sampler: ["sampler", 0], sigmas: ["sigmas", 0], latent_image: ["condition", 1] } };
  wf.decode = { class_type: "VAEDecode", inputs: { samples: ["sample", 0], vae: ["vae", 0] } };
  wf.audio = { class_type: "VAEDecodeAudio", inputs: { samples: ["sample", 0], vae: ["audioVae", 0] } };
  wf.video = { class_type: "CreateVideo", inputs: { images: ["decode", 0], audio: ["audio", 0], fps: 24, bit_depth: 8 } };
  wf.save = { class_type: "SaveVideo", inputs: { video: ["video", 0], filename_prefix: a.outputPrefix, format: "mp4", codec: "h264" } };
}

/** Conditioning node `id` at a given canvas; the refine pass builds a second one at its larger size. */
function addCondition(wf: Workflow, a: SegmentGraphArgs, id: string, width: number, height: number, withRefPrefix: boolean): void {
  const length = h3Length(a.durationSec);
  if (a.mode === "ref") {
    const refs = a.refs!;
    // "max" keeps refs up to a 2048 short edge (best identity fidelity, slower) instead of shrinking them to the canvas area.
    wf[id] = {
      class_type: "MiniMaxH3ReferenceToVideo",
      inputs: { clip: ["clip", 0], vae: ["vae", 0], audio_vae: ["audioVae", 0], prompt: (withRefPrefix ? refPrefix(refs) : "") + a.prompt, width, height, length, ref_image_size: "max" },
    };
    addReferenceInputs(wf, id, refs);
    return;
  }
  wf[id] = { class_type: "MiniMaxH3ImageToVideo", inputs: { clip: ["clip", 0], vae: ["vae", 0], prompt: a.prompt, width, height, length } };
  if (a.mode === "frames") {
    const suffix = id === "condition" ? "fit" : "rfit";
    wf[id].inputs.first_frame = fitFrame(wf, "first", a.first!, width, height, `first_${suffix}`);
    if (a.last) wf[id].inputs.last_frame = fitFrame(wf, "last", a.last, width, height, `last_${suffix}`);
  }
}

/**
 * Motion context (ComfyUI-H3-Motion-Context-MultiRef): the previous take's last `ctx` frames and its tail audio
 * become never-denoised guides at the head of this clip. In 首尾帧 mode the first-frame guide moves to the first
 * frame after the context (video_pipeline_context's shift node). Returns the conditioning to sample with.
 */
function addMotion(wf: Workflow, a: SegmentGraphArgs, condId: string, latent: Link, ids: { shift: string; motion: string }): Link {
  const m = a.motion;
  if (!m) return [condId, 0];
  wf.prev = { class_type: "LoadVideo", inputs: { file: m.video } };
  wf.prevParts = { class_type: "GetVideoComponents", inputs: { video: ["prev", 0] } };
  let positive: Link = [condId, 0];
  if (a.mode === "frames") {
    wf[ids.shift] = { class_type: "VideoPipelineShiftH3Guides", inputs: { positive, first_frame_index: m.ctx, last_frame_index: h3Length(a.durationSec) - 1 } };
    positive = [ids.shift, 0];
  }
  wf[ids.motion] = {
    class_type: "MiniMaxH3MotionContext",
    inputs: {
      conditioning: positive, vae: ["vae", 0], latent, context_frames: ["prevParts", 0], context_length: m.ctx,
      encode_mode: "video", anchor_mode: "head", crop: "center", audio_context_length: m.actx, audio_mode: "timeline", target_start: 0,
      audio_vae: ["audioVae", 0], context_audio: ["prevParts", 1],
    },
  };
  return [ids.motion, 0];
}

/**
 * Refine (as in MiniMax H3 Extender v3.0.5) via Comfyui-MMH3-UltimateUpscale: the learned H3 3D latent upscaler
 * resizes the video stream to the refine canvas, then one low-denoise pass re-samples it with conditioning built
 * at that size (no temporal / spatial split).
 */
function addRefine(wf: Workflow, a: SegmentGraphArgs, model: Link, withRefPrefix: boolean): void {
  const r = a.refine!;
  wf.upParams = { class_type: "MMH3LatentUpscaleWithModelParams", inputs: { model_name: H3.latentUpscaler, width: r.width, height: r.height, device: "cuda", precision: "bf16" } };
  addCondition(wf, a, "refineCond", r.width, r.height, withRefPrefix);
  const positive = addMotion(wf, a, "refineCond", ["refineCond", 1], { shift: "refineShiftGuides", motion: "refineMotion" });
  wf.refineSigmas = { class_type: "BasicScheduler", inputs: { model, scheduler: "simple", steps: r.steps, denoise: r.denoise } };
  wf.refineSample = {
    class_type: "MMH3UltimateUpscale",
    inputs: { model, conditioning: positive, latent: ["sample", 0], noise: ["noise", 0], sampler: ["sampler", 0], sigmas: ["refineSigmas", 0], cfg: 1, latent_upscale_param: ["upParams", 0] },
  };
  // Picture from the refined latent; sound stays the first pass's, as the Extender does.
  wf.decode.inputs.samples = ["refineSample", 0];
}

type Built = { wf: Workflow; model: Link; withRefPrefix: boolean };

function buildStandardOrTurbo(a: SegmentGraphArgs): Built {
  const turbo = a.model === "turbo";
  const ref = a.mode === "ref";
  const model: Link = turbo ? ["lora", 0] : ["unet", 0];
  const wf: Workflow = {
    unet: { class_type: "UNETLoader", inputs: { unet_name: a.weights === "w6a8" ? (ref ? H3.ref2vaW6a8 : H3.fl2vaW6a8) : ref ? H3.ref2va : H3.fl2va, weight_dtype: "default" } },
    guider: { class_type: "BasicGuider", inputs: { model, conditioning: ["condition", 0] } },
    sampler: { class_type: "KSamplerSelect", inputs: { sampler_name: "res_multistep" } },
    sigmas: { class_type: "BasicScheduler", inputs: { model, scheduler: "simple", steps: turbo ? 8 : 20, denoise: 1 } },
  };
  if (turbo) wf.lora = { class_type: "LoraLoaderModelOnly", inputs: { model: ["unet", 0], lora_name: ref ? H3.r2vTurboLora : H3.i2vTurboLora, strength_model: 1 } };
  return { wf, model, withRefPrefix: true };
}

/** Mirrors web's fastMinimaxH3 recipe: fused model, shift 12/3, Euler, four manual sigmas. */
function buildFast(): Built {
  const wf: Workflow = {
    model: { class_type: "DiffusionModelLoaderKJ", inputs: { model_name: H3.fast, weight_dtype: "default", compute_dtype: "default", patch_cublaslinear: false, sage_attention: "disabled", enable_fp16_accumulation: true } },
    shift: { class_type: "MiniMaxH3SigmaShift", inputs: { model: ["model", 0], shift_video: 12, shift_audio: 3 } },
    guider: { class_type: "BasicGuider", inputs: { model: ["shift", 0], conditioning: ["condition", 0] } },
    sampler: { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } },
    sigmas: { class_type: "ManualSigmas", inputs: { sigmas: "0.9999166, 0.9728326, 0.9230769, 0.8, 0.0" } },
  };
  return { wf, model: ["shift", 0], withRefPrefix: false };
}

/**
 * Fast tier on another merged few-step model (ErosMax). beta4 mirrors video-pc MiniMax_Extender.json: UNETLoader →
 * ModelAttentionBackend → 4 steps euler / simple, CFG 1. beta6 mirrors h3director.json: UNETLoader → BlockSparseAttention
 * (vsa) → ModelAttentionBackend → MiniMaxH3SigmaShift, sigmas from BasicScheduler on the shifted model (Director core_sampling).
 */
function buildMergedFast(m: FastModel): Built {
  const wf: Workflow = { model: { class_type: "UNETLoader", inputs: { unet_name: m.unet, weight_dtype: "default" } } };
  let model: Link = ["model", 0];
  if (m.sparse) {
    wf.sparse = {
      class_type: "BlockSparseAttention",
      inputs: {
        model, selection: "vsa", "selection.keep_percent": m.sparse.keepPercent, start_percent: m.sparse.start, end_percent: m.sparse.end,
        dense_blocks: "", min_tokens: 12288, extra_tokens: 256, sink_conditioning: "exact_kv_and_rows", verbose: false,
      },
    };
    model = ["sparse", 0];
  }
  if (m.attention) {
    wf.attention = { class_type: "ModelAttentionBackend", inputs: { model, attention: m.attention } };
    model = ["attention", 0];
  }
  if (m.shift) {
    wf.shift = { class_type: "MiniMaxH3SigmaShift", inputs: { model, shift_video: m.shift.video, shift_audio: m.shift.audio } };
    model = ["shift", 0];
  }
  wf.guider = { class_type: "BasicGuider", inputs: { model, conditioning: ["condition", 0] } };
  wf.sampler = { class_type: "KSamplerSelect", inputs: { sampler_name: m.sampler ?? "euler" } };
  wf.sigmas = { class_type: "BasicScheduler", inputs: { model, scheduler: "simple", steps: m.steps ?? 4, denoise: 1 } };
  return { wf, model, withRefPrefix: false };
}

/** Frames faded back to the unrefined clip after the Motion seam (MiniMax H3 Director FACE_REFINE_SEAM_FADE_FRAMES). */
const FACE_SEAM_FADE = 12;

/**
 * Director face-refine defaults (MiniMaxH3DirectorFaceRefine), applied by the H3VFaceRefine wrapper node, except two
 * speedups: the canvas follows the face (auto_capped_768: face × crop_factor on the 32 grid, 512–768) instead of a fixed
 * 768², and Fast models refine in their own step count (4 for the 4-step distilled ones, 8 for ErosMax beta6).
 */
function addFaceFix(wf: Workflow, a: SegmentGraphArgs, images: Link, model: Link): Link {
  const refs = a.mode === "ref" ? (a.refs?.images ?? []).slice(0, 3) : [];
  wf.faceFix = {
    class_type: "H3VFaceRefine",
    inputs: {
      images, model, clip: ["clip", 0], vae: ["vae", 0], audio_vae: ["audioVae", 0], prompt: a.prompt, seed: a.seed,
      detector: "face_yolov8m.pt", confidence: 0.35, crop_factor: 2.5, canvas_mode: "auto_capped_768", canvas_width: 768, canvas_height: 768,
      select: "largest_face", denoise: 0.4, steps: a.model === "fast" ? (a.fastModel?.steps ?? 4) : 8, sampler: "euler", scheduler: "simple", shift_video: 12, shift_audio: 3,
      paste_region: "face_only", mask_dilation: 16, feather: 24, colour_match: 1, blend: 1,
      fade_head: a.motion ? FACE_SEAM_FADE : 0, fade_tail: 0,
      ...Object.fromEntries(refs.map((_, i) => [`ref_image_${i + 1}`, [`ri${i}`, 0]])),
    },
  };
  return ["faceFix", 0];
}

/** Tiling of the workflow's SeedVR2 VAE encode / decode. */
const SV_TILES = { tile_size: 512, overlap: 128, temporal_size: 64, temporal_overlap: 8 };

/**
 * Refine · SeedVR2: the subgraph of video-pc's utility_seedvr2_3b_int8_upscale_video, flattened (its video slice and
 * Split Latent switches become plain wiring). Resize by the multiplier → SeedVR2 preprocess → tiled encode →
 * (temporal chunks) → one-step KSampler on SeedVR2 conditioning → (merge) → tiled decode → colour match to the resize.
 */
function addSeedVR2(wf: Workflow, sv: SeedVR2Args, images: Link): Link {
  wf.svResize = { class_type: "ResizeImageMaskNode", inputs: { input: images, resize_type: "scale by multiplier", "resize_type.multiplier": sv.scale, scale_method: "lanczos" } };
  wf.svPre = { class_type: "SeedVR2Preprocess", inputs: { resized_images: ["svResize", 0] } };
  wf.svUnet = { class_type: "UNETLoader", inputs: { unet_name: sv.unet, weight_dtype: "default" } };
  wf.svVae = { class_type: "VAELoader", inputs: { vae_name: sv.vae } };
  wf.svEncode = { class_type: "VAEEncodeTiled", inputs: { pixels: ["svPre", 0], vae: ["svVae", 0], ...SV_TILES } };
  let latent: Link = ["svEncode", 0];
  if (sv.split) {
    wf.svChunk = { class_type: "SeedVR2TemporalChunk", inputs: { latent, temporal_overlap: sv.overlap, chunking_mode: "auto" } };
    latent = ["svChunk", 0];
  }
  wf.svCond = { class_type: "SeedVR2Conditioning", inputs: { model: ["svUnet", 0], vae_conditioning: latent } };
  wf.svSample = {
    class_type: "KSampler",
    inputs: { model: ["svUnet", 0], positive: ["svCond", 0], negative: ["svCond", 1], latent_image: latent, seed: sv.seed, steps: 1, cfg: 1, sampler_name: sv.sampler, scheduler: sv.scheduler, denoise: sv.denoise },
  };
  let sampled: Link = ["svSample", 0];
  if (sv.split) {
    wf.svMerge = { class_type: "SeedVR2TemporalMerge", inputs: { latents: sampled, temporal_overlap: ["svChunk", 1] } };
    sampled = ["svMerge", 0];
  }
  wf.svDecode = { class_type: "VAEDecodeTiled", inputs: { samples: sampled, vae: ["svVae", 0], ...SV_TILES } };
  wf.svPost = { class_type: "SeedVR2PostProcessing", inputs: { images: ["svDecode", 0], original_resized_images: ["svResize", 0], color_correction_method: sv.color } };
  return ["svPost", 0];
}

export function buildSegmentGraph(a: SegmentGraphArgs): Graph {
  validate(a);
  const fm = a.fastModel;
  const { wf, model: baseModel, withRefPrefix } = a.model !== "fast" ? buildStandardOrTurbo(a) : fm && fm.unet !== H3.fast ? buildMergedFast(fm) : buildFast();
  let model = baseModel;
  if (a.preview) {
    wf.preview = {
      class_type: "ModelPreviewOverrideKJ",
      inputs: { model: baseModel, max_resolution: 512, jpeg_quality: 80, suppress_default_preview: true, preview_frames: 16, preview_fps: 12, tiny_vae: "taeh3.safetensors" },
    };
    model = ["preview", 0];
    wf.guider.inputs.model = model;
    if (wf.sigmas.class_type === "BasicScheduler") wf.sigmas.inputs.model = model;
  }
  commonTail(wf, a);
  addCondition(wf, a, "condition", a.width, a.height, withRefPrefix);
  wf.guider.inputs.conditioning = addMotion(wf, a, "condition", ["condition", 1], { shift: "shiftGuides", motion: "motion" });
  if (a.refine) addRefine(wf, a, model, withRefPrefix);
  let images: Link = ["decode", 0];
  if (a.motion) {
    // Drop the pinned head (the previous take's tail) from picture and sound alike.
    wf.trim = { class_type: "MiniMaxH3MotionContextTrim", inputs: { images, trim_frames: ["motion", 1], audio: ["audio", 0], fps: 24, match_tail: true, video_crossfade_frames: a.motion.ctx } };
    images = ["trim", 0];
    wf.video.inputs.audio = ["trim", 1];
  }
  if (a.faceFix) images = addFaceFix(wf, a, images, baseModel);
  // SeedVR2 goes last, on exactly the frames that are delivered; its canvas is the H3 canvas × multiplier.
  if (a.seedvr2) images = addSeedVR2(wf, a.seedvr2, images);
  const canvas = a.refine ?? a;
  const out = a.outputSize;
  if (out && (a.seedvr2 || out.width !== canvas.width || out.height !== canvas.height)) {
    wf.outFit = { class_type: "ImageScale", inputs: { image: images, width: out.width, height: out.height, upscale_method: "bilinear", crop: "center" } };
    images = ["outFit", 0];
  }
  wf.video.inputs.images = images;
  const samplers = ["sample", ...(a.refine ? ["refineSample"] : []), ...(a.faceFix ? ["faceFix"] : []), ...(a.seedvr2 ? ["svSample"] : [])];
  return { workflow: wf, samplerNode: samplers.join(",") };
}
