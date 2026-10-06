import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { removeResources } from "@/lib/ops";

/** 批量删除 (design v20): ids already gone are skipped. */
export const POST = route(async (req: Request) => {
  const { ids } = await readJson(req, z.object({ ids: z.array(z.string()).min(1, "请选择要删除的资源").max(500) }));
  return json({ deleted: await removeResources(ids) });
});
