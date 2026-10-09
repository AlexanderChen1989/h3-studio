import { json, readJson, route } from "@/lib/http";
import { submitUpscale, UpscaleSchema } from "@/lib/jobs/submit";

type Ctx = { params: Promise<{ id: string }> };

/** 图片超分 (design v25): `{ model, scale }` → the new image, generating beside the source. */
export const POST = route(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  return json({ resource: await submitUpscale({ ...(await readJson(req, UpscaleSchema)), resId: id }) });
});
