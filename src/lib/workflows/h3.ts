import { h3Frames, h3Length, SEG_MAX_SEC, SEG_MIN_SEC } from "../dims";
import type { SegmentMode, VideoModel } from "../labels";
import { H3 } from "./models";
import { addReferenceInputs, checkRefs, refPrefix, type RefInputs } from "./reference-inputs";
import type { Graph, Link, Workflow } from "./types";

export type AttentionBackend = "pytorch attention" | "comfy kitchen attention";
/** BlockSparseAttention "vsa": each query cube keeps keepPercent of the video cubes between start and end of sampling. */
export type SparseAttention = { keepPercent: number; start: number; end: number };
/** Ref2VAVSAGatePatch (Kablex/ComfyUI-Ref2VA-VSA): transplanted FastH3 VSA gates; text / reference rows stay dense. */
export type VsaGate = { file: string; sparsity: number };
/** Model patches, applied in this order as h3director.json loads ErosMax beta6. */
type ModelPatches = { sparse?: SparseAttention; attention?: AttentionBackend; shift?: { video: number; audio: number } };
/**
 * Fast-tier base model, shared by all three segment modes; sampling defaults to 4 steps euler without a sigma shift.
 * refPrefix: 引用 prompts start with the reference tags, as for the REF2VA base model (FastH3-Omni was tested that way).
 */
export type FastModel = ModelPatches & { unet: string; vsaGate?: VsaGate; steps?: number; sampler?: string; refPrefix?: boolean };
/**
 * A distillation LoRA on the FL2VA / REF2VA base model (or on `base`, e.g. a REF2VA fine-tune); without one Turbo uses
 * its v1.0 LoRA at 8 steps res_multistep.
 */
export type TurboLora = ModelPatches & { file: string; base?: string; steps?: number; sampler?: string };

export type SegmentGraphArgs = {
  mode: SegmentMode; model: VideoModel; prompt: string;
  width: number; height: number; durationSec: number; seed: number; outputPrefix: string;
  first?: string; last?: string; refs?: RefInputs;
  /** Standard/Turbo FL2VA/REF2VA quantization; Fast always uses its fused model. */
  weights?: "int8" | "w6a8";
  /** Fast base model; defaults to the fused model. */
  fastModel?: FastModel;
  /** Turbo's LoRA, or Fast on the base model with a few-step LoRA instead of a merged model. */
  lora?: TurboLora;
  /** Exact delivery size (multiples of 8); the 32-aligned canvas is center-cropped to it after decode. */
  outputSize?: { width: number; height: number };
  /** Motion · 运动连贯: the previous segment's take (uploaded input) whose tail is pinned at the head. */
  motion?: MotionArgs;
  /** Refine · 精修放大: learned latent upscale to width×height (see refineCanvas) + a low-denoise second pass. */
  refine?: RefineArgs;
  /** Live preview: animated TAEH3 frames each step (KJNodes ModelPreviewOverrideKJ → `kj_preview_override` events). */
  preview?: boolean;
  /** 人脸修复: Director-style face refine on the delivered frames (h3v_face_refine custom node on video-pc). */
  faceFix?: boolean;
  /** 清晰增强: NVIDIA RTX Deblur on the delivered frames (Deno Custom Nodes + nvidia-vfx on the ComfyUI). */
  sharpen?: boolean;
  /** 对白 · TTS: the segment's dubbing (uploaded input). 文生 / 首尾帧 anchor it as a guide; 引用 gets it as a reference. */
  dialogue?: string;
};
export type MotionArgs = { video: string; ctx: number; actx: number };
export type RefineArgs = { width: number; height: number; steps: number; denoise: number };

function validate(a: SegmentGraphArgs): void {
  if (!Number.isInteger(a.durationSec) || a.durationSec < SEG_MIN_SEC || a.durationSec > SEG_MAX_SEC) throw new Error(`时长须为 ${SEG_MIN_SEC}–${SEG_MAX_SEC} 秒的整数`);
  if (a.width % 32 || a.height % 32) throw new Error("H3 生成尺寸须为 32 的倍数");
  if (a.mode === "text" && !a.prompt.trim()) throw new Error("请先填写提示词");
  if (a.mode === "frames" && !a.first && !a.motion) throw new Error("首尾帧模式需要首帧图片");
  if (a.mode === "ref") checkRefs(a.refs ?? { images: [], videos: [], audios: [] });
  if (a.refine && (a.refine.width % 32 || a.refine.height % 32)) throw new Error("Refine 尺寸须为 32 的倍数");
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

/**
 * Frames sampled: the delivered length, plus with Motion the pinned head that is trimmed off afterwards, so a connected
 * segment still delivers its full duration (Director generation_frame_budget; standalone Motion Context comes out short).
 */
const sampleLength = (a: SegmentGraphArgs): number => (a.motion ? h3Frames(h3Length(a.durationSec) + a.motion.ctx) : h3Length(a.durationSec));

/** Conditioning node `id` at a given canvas; the refine pass builds a second one at its larger size. */
function addCondition(wf: Workflow, a: SegmentGraphArgs, id: string, width: number, height: number, withRefPrefix: boolean): void {
  const length = sampleLength(a);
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
    // With Motion the previous take's tail is the head: the first frame gives way to it (Director fl2v continuity).
    if (!a.motion) wf[id].inputs.first_frame = fitFrame(wf, "first", a.first!, width, height, `first_${suffix}`);
    if (a.last) wf[id].inputs.last_frame = fitFrame(wf, "last", a.last, width, height, `last_${suffix}`);
  }
}

/**
 * Motion context (ComfyUI-H3-Motion-Context-MultiRef): the previous take's last `ctx` frames and its tail audio
 * become never-denoised guides at the head of this clip. In 首尾帧 mode they replace the first frame, and the
 * last-frame guide moves from the sample's end to the last delivered frame (video_pipeline_context's shift node).
 * Returns the conditioning to sample with.
 */
function addMotion(wf: Workflow, a: SegmentGraphArgs, condId: string, latent: Link, ids: { shift: string; motion: string }): Link {
  const m = a.motion;
  if (!m) return [condId, 0];
  wf.prev = { class_type: "LoadVideo", inputs: { file: m.video } };
  wf.prevParts = { class_type: "GetVideoComponents", inputs: { video: ["prev", 0] } };
  let positive: Link = [condId, 0];
  if (a.mode === "frames" && a.last) {
    wf[ids.shift] = { class_type: "VideoPipelineShiftH3Guides", inputs: { positive, first_frame_index: m.ctx, last_frame_index: m.ctx + h3Length(a.durationSec) - 1 } };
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

function patchModel(wf: Workflow, model: Link, p: ModelPatches): Link {
  if (p.sparse) {
    wf.sparse = {
      class_type: "BlockSparseAttention",
      inputs: {
        model, selection: "vsa", "selection.keep_percent": p.sparse.keepPercent, start_percent: p.sparse.start, end_percent: p.sparse.end,
        dense_blocks: "", min_tokens: 12288, extra_tokens: 256, sink_conditioning: "exact_kv_and_rows", verbose: false,
      },
    };
    model = ["sparse", 0];
  }
  if (p.attention) {
    wf.attention = { class_type: "ModelAttentionBackend", inputs: { model, attention: p.attention } };
    model = ["attention", 0];
  }
  if (p.shift) {
    wf.shift = { class_type: "MiniMaxH3SigmaShift", inputs: { model, shift_video: p.shift.video, shift_audio: p.shift.audio } };
    model = ["shift", 0];
  }
  return model;
}

const turboLora = (a: SegmentGraphArgs): TurboLora | undefined =>
  a.lora ?? (a.model === "turbo" ? { file: a.mode === "ref" ? H3.r2vTurboLora : H3.i2vTurboLora } : undefined);

/** FL2VA / REF2VA: 20 steps for 标准; Turbo (or a Fast LoRA recipe) adds the LoRA and its patches. */
function buildBase(a: SegmentGraphArgs): Built {
  const ref = a.mode === "ref";
  const lora = turboLora(a);
  const wf: Workflow = {
    unet: { class_type: "UNETLoader", inputs: { unet_name: lora?.base ?? (a.weights === "w6a8" ? (ref ? H3.ref2vaW6a8 : H3.fl2vaW6a8) : ref ? H3.ref2va : H3.fl2va), weight_dtype: "default" } },
  };
  let model: Link = ["unet", 0];
  if (lora) {
    wf.lora = { class_type: "LoraLoaderModelOnly", inputs: { model, lora_name: lora.file, strength_model: 1 } };
    model = patchModel(wf, ["lora", 0], lora);
  }
  wf.guider = { class_type: "BasicGuider", inputs: { model, conditioning: ["condition", 0] } };
  wf.sampler = { class_type: "KSamplerSelect", inputs: { sampler_name: lora?.sampler ?? "res_multistep" } };
  wf.sigmas = { class_type: "BasicScheduler", inputs: { model, scheduler: "simple", steps: lora ? (lora.steps ?? 8) : 20, denoise: 1 } };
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
 * Fast tier on another merged few-step model (ErosMax, FastH3-Omni). beta4 mirrors video-pc MiniMax_Extender.json:
 * UNETLoader → ModelAttentionBackend → 4 steps euler / simple, CFG 1. beta6 mirrors h3director.json: UNETLoader →
 * BlockSparseAttention (vsa) → ModelAttentionBackend → MiniMaxH3SigmaShift, sigmas from BasicScheduler on the shifted
 * model (Director core_sampling); Omni loads the same way at 8 steps euler, shift 12/3.
 */
function buildMergedFast(m: FastModel): Built {
  const wf: Workflow = { model: { class_type: "UNETLoader", inputs: { unet_name: m.unet, weight_dtype: "default" } } };
  let model: Link = ["model", 0];
  if (m.vsaGate) {
    // Its own attention path: it refuses another attention override or sparse patch on the same model.
    wf.vsaGate = { class_type: "Ref2VAVSAGatePatch", inputs: { model, gate_file: m.vsaGate.file, sparsity: m.vsaGate.sparsity } };
    model = ["vsaGate", 0];
  }
  model = patchModel(wf, model, m);
  wf.guider = { class_type: "BasicGuider", inputs: { model, conditioning: ["condition", 0] } };
  wf.sampler = { class_type: "KSamplerSelect", inputs: { sampler_name: m.sampler ?? "euler" } };
  wf.sigmas = { class_type: "BasicScheduler", inputs: { model, scheduler: "simple", steps: m.steps ?? 4, denoise: 1 } };
  return { wf, model, withRefPrefix: m.refPrefix ?? false };
}

/** Frames faded back to the unrefined clip after the Motion seam (MiniMax H3 Director FACE_REFINE_SEAM_FADE_FRAMES). */
const FACE_SEAM_FADE = 12;

/**
 * Director face-refine defaults (MiniMaxH3DirectorFaceRefine), applied by the H3VFaceRefine wrapper node, except two
 * speedups: the canvas follows the face (auto_capped_768: face × crop_factor on the 32 grid, 512–768) instead of a fixed
 * 768², and few-step models refine in their own step count (4 for the 4-step distilled ones, 10 for ErosMax beta6).
 */
function addFaceFix(wf: Workflow, a: SegmentGraphArgs, images: Link, model: Link): Link {
  const refs = a.mode === "ref" ? (a.refs?.images ?? []).slice(0, 3) : [];
  wf.faceFix = {
    class_type: "H3VFaceRefine",
    inputs: {
      images, model, clip: ["clip", 0], vae: ["vae", 0], audio_vae: ["audioVae", 0], prompt: a.prompt, seed: a.seed,
      detector: "face_yolov8m.pt", confidence: 0.35, crop_factor: 2.5, canvas_mode: "auto_capped_768", canvas_width: 768, canvas_height: 768,
      select: "largest_face", denoise: 0.4, steps: a.lora?.steps ?? (a.model === "fast" ? (a.fastModel?.steps ?? 4) : 8), sampler: "euler", scheduler: "simple", shift_video: 12, shift_audio: 3,
      paste_region: "face_only", mask_dilation: 16, feather: 24, colour_match: 1, blend: 1,
      fade_head: a.motion ? FACE_SEAM_FADE : 0, fade_tail: 0,
      ...Object.fromEntries(refs.map((_, i) => [`ref_image_${i + 1}`, [`ri${i}`, 0]])),
    },
  };
  return ["faceFix", 0];
}

export function buildSegmentGraph(a: SegmentGraphArgs): Graph {
  validate(a);
  const fm = a.fastModel;
  const { wf, model: baseModel, withRefPrefix } = a.model !== "fast" || a.lora ? buildBase(a) : fm && fm.unet !== H3.fast ? buildMergedFast(fm) : buildFast();
  let model = baseModel;
  if (a.preview) {
    // TAEH3 decodes either the whole clip or only its first N latent frames, so ask for every frame (KJ's max):
    // the preview then plays the full take at its own 24 fps. Costs ~+0.6 s/step at 480², ~+2 s/step at 720P.
    wf.preview = {
      class_type: "ModelPreviewOverrideKJ",
      inputs: { model: baseModel, max_resolution: 512, jpeg_quality: 80, suppress_default_preview: true, preview_frames: 1024, preview_fps: 24, tiny_vae: "taeh3.safetensors" },
    };
    model = ["preview", 0];
    wf.guider.inputs.model = model;
    if (wf.sigmas.class_type === "BasicScheduler") wf.sigmas.inputs.model = model;
  }
  commonTail(wf, a);
  addCondition(wf, a, "condition", a.width, a.height, withRefPrefix);
  wf.guider.inputs.conditioning = addMotion(wf, a, "condition", ["condition", 1], { shift: "shiftGuides", motion: "motion" });
  if (a.dialogue && a.mode !== "ref") {
    // The dubbing becomes the sound H3 animates to (lip-sync): an audio guide anchored where the segment's own frames
    // start. 8288, 2026-10-24: the soundtrack then follows the dubbing (speaker similarity 0.93, envelope 0.99).
    wf.dlg = { class_type: "LoadAudio", inputs: { audio: a.dialogue } };
    wf.dlgGuide = {
      class_type: "MiniMaxH3AddGuide",
      inputs: { positive: wf.guider.inputs.conditioning, latent: ["condition", 1], audio_vae: ["audioVae", 0], audio: ["dlg", 0], frame_idx: a.motion?.ctx ?? 0 },
    };
    wf.guider.inputs.conditioning = ["dlgGuide", 0];
  }
  // Refine samples without the preview: whole-clip decodes at its canvas would cost seconds a step.
  if (a.refine) addRefine(wf, a, baseModel, withRefPrefix);
  let images: Link = ["decode", 0];
  if (a.motion) {
    // Keep the pinned head plus the delivered length from picture and sound (the 17k+5 overshoot goes; the trim node
    // refuses sound that does not already span its frames), then drop the head from both.
    const kept = a.motion.ctx + h3Length(a.durationSec);
    wf.keep = { class_type: "ImageFromBatch", inputs: { image: images, batch_index: 0, length: kept } };
    wf.keepAudio = { class_type: "TrimAudioDuration", inputs: { audio: ["audio", 0], start_index: 0, duration: kept / 24 } };
    wf.trim = { class_type: "MiniMaxH3MotionContextTrim", inputs: { images: ["keep", 0], trim_frames: ["motion", 1], audio: ["keepAudio", 0], fps: 24, match_tail: true, video_crossfade_frames: a.motion.ctx } };
    images = ["trim", 0];
    wf.video.inputs.audio = ["trim", 1];
  }
  if (a.faceFix) images = addFaceFix(wf, a, images, baseModel);
  const canvas = a.refine ?? a;
  const out = a.outputSize;
  if (out && (out.width !== canvas.width || out.height !== canvas.height)) {
    wf.outFit = { class_type: "ImageScale", inputs: { image: images, width: out.width, height: out.height, upscale_method: "bilinear", crop: "center" } };
    images = ["outFit", 0];
  }
  if (a.sharpen) {
    // Same-size Deblur Ultra: ~3 s for a 5 s 720P clip on video-pc's RTX 5090 (2026-10-22); the size inputs only apply to
    // its upscaling modes but are required.
    wf.sharpen = {
      class_type: "DenoRTXVFXEasyUpscale",
      inputs: {
        images, mode: "Deblur Ultra", resize_type: "Same Size", scale: 2, megapixels: 2, width: 1920, height: 1080,
        divisible_by: "1", device: 0, ratio_preset: "16:9", resize_method: "Center Crop (Fill)",
      },
    };
    images = ["sharpen", 0];
  }
  wf.video.inputs.images = images;
  const samplers = ["sample", ...(a.refine ? ["refineSample"] : []), ...(a.faceFix ? ["faceFix"] : [])];
  return { workflow: wf, samplerNode: samplers.join(",") };
}
