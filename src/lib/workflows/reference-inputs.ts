import type { Workflow } from "./types";

export type RefInputs = { images: string[]; videos: string[]; audios: string[] };

/** MiniMaxH3ReferenceToVideo takes up to 9 references (its ref_images autogrow max), 3 videos and 3 audios among them. */
export const MAX_REFS = 9;

export function checkRefs(r: RefInputs): void {
  const total = r.images.length + r.videos.length + r.audios.length;
  if (total === 0) throw new Error("引用模式需要至少一个图片、视频或音频素材");
  if (total > MAX_REFS) throw new Error(`MiniMax H3 最多 ${MAX_REFS} 个引用`);
  if (r.videos.length > 3 || r.audios.length > 3) throw new Error("最多引用 3 段视频、3 段音频");
}

export function refPrefix(r: RefInputs): string {
  const tags = [
    ...r.images.map((_, i) => `<Picture ${i + 1}>`),
    ...r.videos.map((_, i) => `<Video ${i + 1}>`),
    ...r.audios.map((_, i) => `<Audio ${i + 1}>`),
  ].join("、");
  return `使用 ${tags} 作为引用素材，具体的外观、动作与声音用途以以下描述为准。\n\n`;
}

export function addReferenceInputs(wf: Workflow, conditionId: string, r: RefInputs): void {
  checkRefs(r);
  const inputs = wf[conditionId].inputs;
  r.images.forEach((image, i) => {
    wf[`ri${i}`] = { class_type: "LoadImage", inputs: { image } };
    inputs[`ref_images.ref_image_${i}`] = [`ri${i}`, 0];
  });
  r.videos.forEach((file, i) => {
    wf[`rv${i}`] = { class_type: "LoadVideo", inputs: { file } };
    wf[`rv${i}_c`] = { class_type: "GetVideoComponents", inputs: { video: [`rv${i}`, 0] } };
    inputs[`ref_videos.ref_video_${i}`] = [`rv${i}_c`, 0];
  });
  r.audios.forEach((audio, i) => {
    wf[`ra${i}`] = { class_type: "LoadAudio", inputs: { audio } };
    inputs[`ref_audios.ref_audio_${i}`] = [`ra${i}`, 0];
  });
}
