import { h3Length } from "../dims";
import type { SegmentMode, VideoModel } from "../labels";
import { H3 } from "./models";
import { addReferenceInputs, checkRefs, refPrefix, type RefInputs } from "./reference-inputs";
import type { Graph, Link, Workflow } from "./types";

export type AttentionBackend = "pytorch attention" | "comfy kitchen attention";
/** Fast-tier base model, shared by all three segment modes. */
export type FastModel = { unet: string; attention?: AttentionBackend };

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
};

function validate(a: SegmentGraphArgs): void {
  if (!Number.isInteger(a.durationSec) || a.durationSec < 5 || a.durationSec > 15) throw new Error("时长须为 5–15 秒的整数");
  if (a.width % 32 || a.height % 32) throw new Error("H3 生成尺寸须为 32 的倍数");
  if (a.mode === "text" && !a.prompt.trim()) throw new Error("请先填写提示词");
  if (a.mode === "frames" && !a.first) throw new Error("首尾帧模式需要首帧图片");
  if (a.mode === "ref") checkRefs(a.refs ?? { images: [], videos: [], audios: [] });
}

function fitFrame(wf: Workflow, id: string, image: string, width: number, height: number): Link {
  wf[id] = { class_type: "LoadImage", inputs: { image } };
  wf[`${id}_fit`] = { class_type: "ImageScale", inputs: { image: [id, 0], width, height, upscale_method: "bilinear", crop: "center" } };
  return [`${id}_fit`, 0];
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

function addCondition(wf: Workflow, a: SegmentGraphArgs, withRefPrefix: boolean): void {
  const length = h3Length(a.durationSec);
  if (a.mode === "ref") {
    const refs = a.refs!;
    // "max" keeps refs up to a 2048 short edge (best identity fidelity, slower) instead of shrinking them to the canvas area.
    wf.condition = {
      class_type: "MiniMaxH3ReferenceToVideo",
      inputs: { clip: ["clip", 0], vae: ["vae", 0], audio_vae: ["audioVae", 0], prompt: (withRefPrefix ? refPrefix(refs) : "") + a.prompt, width: a.width, height: a.height, length, ref_image_size: "max" },
    };
    addReferenceInputs(wf, "condition", refs);
    return;
  }
  wf.condition = { class_type: "MiniMaxH3ImageToVideo", inputs: { clip: ["clip", 0], vae: ["vae", 0], prompt: a.prompt, width: a.width, height: a.height, length } };
  if (a.mode === "frames") {
    wf.condition.inputs.first_frame = fitFrame(wf, "first", a.first!, a.width, a.height);
    if (a.last) wf.condition.inputs.last_frame = fitFrame(wf, "last", a.last, a.width, a.height);
  }
}

function buildStandardOrTurbo(a: SegmentGraphArgs): Workflow {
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
  commonTail(wf, a);
  addCondition(wf, a, true);
  return wf;
}

/** Mirrors web's fastMinimaxH3 recipe: fused model, shift 12/3, Euler, four manual sigmas. */
function buildFast(a: SegmentGraphArgs): Workflow {
  const wf: Workflow = {
    model: { class_type: "DiffusionModelLoaderKJ", inputs: { model_name: H3.fast, weight_dtype: "default", compute_dtype: "default", patch_cublaslinear: false, sage_attention: "disabled", enable_fp16_accumulation: true } },
    shift: { class_type: "MiniMaxH3SigmaShift", inputs: { model: ["model", 0], shift_video: 12, shift_audio: 3 } },
    guider: { class_type: "BasicGuider", inputs: { model: ["shift", 0], conditioning: ["condition", 0] } },
    sampler: { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } },
    sigmas: { class_type: "ManualSigmas", inputs: { sigmas: "0.9999166, 0.9728326, 0.9230769, 0.8, 0.0" } },
  };
  commonTail(wf, a);
  addCondition(wf, a, false);
  return wf;
}

/**
 * Fast tier on another merged few-step model (ErosMax), mirroring video-pc MiniMax_Extender.json:
 * UNETLoader → ModelAttentionBackend → 4 steps euler / simple, CFG 1.
 */
function buildMergedFast(a: SegmentGraphArgs, m: FastModel): Workflow {
  const model: Link = m.attention ? ["attention", 0] : ["model", 0];
  const wf: Workflow = {
    model: { class_type: "UNETLoader", inputs: { unet_name: m.unet, weight_dtype: "default" } },
    guider: { class_type: "BasicGuider", inputs: { model, conditioning: ["condition", 0] } },
    sampler: { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } },
    sigmas: { class_type: "BasicScheduler", inputs: { model, scheduler: "simple", steps: 4, denoise: 1 } },
  };
  if (m.attention) wf.attention = { class_type: "ModelAttentionBackend", inputs: { model: ["model", 0], attention: m.attention } };
  commonTail(wf, a);
  addCondition(wf, a, false);
  return wf;
}

export function buildSegmentGraph(a: SegmentGraphArgs): Graph {
  validate(a);
  const fm = a.fastModel;
  const workflow = a.model !== "fast" ? buildStandardOrTurbo(a) : fm && fm.unet !== H3.fast ? buildMergedFast(a, fm) : buildFast(a);
  const out = a.outputSize;
  if (out && (out.width !== a.width || out.height !== a.height)) {
    workflow.outFit = { class_type: "ImageScale", inputs: { image: ["decode", 0], width: out.width, height: out.height, upscale_method: "bilinear", crop: "center" } };
    workflow.video.inputs.images = ["outFit", 0];
  }
  return { workflow, samplerNode: "sample" };
}
