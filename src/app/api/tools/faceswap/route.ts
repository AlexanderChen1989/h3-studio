import { json, readJson, route } from "@/lib/http";
import { FaceSwapSchema, submitFaceSwap } from "@/lib/jobs/submit";

export const POST = route(async (req: Request) => json({ resource: await submitFaceSwap(await readJson(req, FaceSwapSchema)) }));
