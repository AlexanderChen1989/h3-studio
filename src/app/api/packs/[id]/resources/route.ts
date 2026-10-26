import { z } from "zod";
import { json, readJson, route } from "@/lib/http";
import { commitUploads } from "@/lib/ops";

const Body = z.object({ uploads: z.array(z.object({ uploadId: z.string(), filename: z.string().min(1).max(255), source: z.enum(["upload", "camera"]).optional() })).min(1).max(50) });
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { uploads } = await readJson(req, Body);
  return json({ resources: await commitUploads((await ctx.params).id, uploads) });
});
