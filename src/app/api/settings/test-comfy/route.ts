import { z } from "zod";
import { ComfyClient } from "@/lib/comfy/client";
import { json, readJson, route } from "@/lib/http";

export const POST = route(async (req: Request) => {
  const { url } = await readJson(req, z.object({ url: z.string().url("ComfyUI 地址无效") }));
  return json(await new ComfyClient(url).ping());
});
