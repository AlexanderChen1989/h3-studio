import { z } from "zod";
import { comfyClient, comfyKey } from "@/lib/comfy/client";
import { freeMemory, knownComfyUrls, memoryStatus } from "@/lib/comfy/memory";
import { json, readJson, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";

/** 释放内存: unload a ComfyUI's models and clear its cache (at once when idle, otherwise after the running prompt). */
export const POST = route(async (req: Request) => {
  const { url } = await readJson(req, z.object({ url: z.string() }));
  const key = comfyKey(url);
  if (!knownComfyUrls().includes(key)) throw new UserError("不是平台使用的 ComfyUI");
  if (!(await freeMemory(comfyClient(key), "管理员手动释放"))) throw new UserError("ComfyUI 没有响应，未能释放内存", 502);
  repo.logEvent("setting", "释放 ComfyUI 内存", key);
  return json({ lastFree: memoryStatus(key).lastFree });
}, { admin: true });
