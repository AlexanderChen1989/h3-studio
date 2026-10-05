import { json, readJson, route } from "@/lib/http";
import { ImageGenSchema, submitImages } from "@/lib/jobs/submit";

export const POST = route(async (req: Request) => json({ resources: await submitImages(await readJson(req, ImageGenSchema)) }));
