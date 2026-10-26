import { randomBytes } from "node:crypto";
import { extOf, mediaKind, saveStream } from "@/lib/files";
import { json, route, UserError } from "@/lib/http";

export const POST = route(async (req: Request) => {
  const filename = new URL(req.url).searchParams.get("filename")?.trim() || "";
  const kind = mediaKind(filename);
  if (!kind) throw new UserError("不支持的文件类型：仅支持图片 PNG/JPG/WEBP、视频 MP4/MOV/WEBM、音频 WAV/MP3/M4A/FLAC/OGG/OPUS/AAC");
  if (!req.body) throw new UserError("文件为空");
  const uploadId = `up_${randomBytes(5).toString("hex")}${extOf(filename)}`;
  try {
    await saveStream(req.body, `tmp/${uploadId}`);
  } catch (e) {
    throw new UserError((e as Error).message, 413);
  }
  return json({ uploadId, kind, filename });
});
