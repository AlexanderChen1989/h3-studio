import type { ActiveJob, Pack, Resource, Segment, Take, Video } from "@/lib/types";
import { DEF_MOTION, DEF_REFINE, segSig } from "@/lib/video-settings";
import { outputLabel } from "../vm";

/** Test data for the phone's derivations (round 3 tests); mvm.test.ts keeps its own. */
export const V: Video = { id: "v1", name: "雨夜追踪 · 预告片", ratio: "16:9", res: "720P", ownerId: "u1", createdAt: 1, packIds: ["p1"], motion: DEF_MOTION, refine: DEF_REFINE };
export const P: Pack = { id: "p1", name: "角色 · 阿离", description: "", ownerId: "u1", createdAt: 1 };
let sn = 0;
export const seg = (o: Partial<Segment> = {}): Segment => ({
  id: `s${++sn}`, videoId: "v1", position: sn, name: `片段${sn}`, mode: "text", model: "fast", durationSec: 5, prompt: "雨夜", rewrite: null,
  firstRes: null, lastRes: null, refs: [], status: "draft", stopped: false, outputFile: null, thumb: null, faceFix: false, sharpen: false, motion: false,
  genRatio: null, genRes: null, genDims: null, genSig: null, error: null, jobId: null, seed: null, takeId: null, subj: [], genPost: null, genBaseDims: null,
  genFps: null, refVoice: {}, swDismiss: false, ...o,
});
/** A finished segment whose take matches `video` at `index`. */
export const done = (index: number, o: Partial<Segment> = {}, video: Video = V): Segment => {
  const s = seg({ status: "done", outputFile: "files/t.mp4", position: index, ...o });
  return { ...s, genDims: outputLabel(video), genSig: segSig(video, s, index), ...o };
};
let tn = 0;
export const take = (s: Segment, o: Partial<Take> = {}): Take => ({
  id: `tk${++tn}`, segmentId: s.id, jobId: null, file: `files/segments/${s.id}_${tn}.mp4`, thumb: null, prompt: s.prompt, mode: s.mode, model: s.model,
  durationSec: s.durationSec, genRatio: "16:9", genRes: "720P", genDims: s.genDims, genSig: s.genSig, seed: 1, createdAt: tn, post: null, sourceTakeId: null,
  baseDims: null, fps: 24, sentPrompt: null, paramSig: null, workflowName: null, recipe: null, workflowGraph: null, ...o,
});
export const res = (id: string, type: Resource["type"], o: Partial<Resource> = {}): Resource => ({
  id, packId: "p1", type, source: "upload", name: type === "voice" ? `阿离 · ${id}` : `${id}.png`, file: `files/${id}`, thumb: null, width: null, height: null,
  durationSec: null, status: "ready", meta: {}, jobId: null, createdAt: 1, description: type === "voice" ? "清冷女声" : "", ...o,
});
export const job = (o: Partial<ActiveJob> = {}): ActiveJob => ({
  id: "j1", kind: "segment", targetId: "s1", promptId: "p", status: "queued", progress: 0, samplerNode: null, workflowName: "wf", label: "片段", whereLabel: "雨夜追踪",
  remoteInputs: [], meta: { durationSec: 5 }, error: null, ownerId: "u1", comfyUrl: null, createdAt: 1, startedAt: null, finishedAt: null, queuePos: 1, ...o,
});
