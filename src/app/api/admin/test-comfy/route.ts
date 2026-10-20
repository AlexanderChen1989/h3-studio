import { z } from "zod";
import { ComfyClient } from "@/lib/comfy/client";
import { json, readJson, route } from "@/lib/http";

/** 测试连接 for an address typed into a config's ComfyUI page, before it is saved. */
export const POST = route(async (req: Request) => {
  const { url } = await readJson(req, z.object({ url: z.url("ComfyUI 地址无效") }));
  return json(await new ComfyClient(url).ping());
}, { admin: true });
