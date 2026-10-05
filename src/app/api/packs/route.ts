import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { createPack } from "@/lib/repo";

export const POST = route(async (req: Request) => {
  const { name } = await readJson(req, z.object({ name: z.string().trim().min(1).max(60).optional() }));
  return json({ pack: createPack(name) });
});
