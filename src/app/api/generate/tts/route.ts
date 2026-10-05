import { json, readJson, route } from "@/lib/http";
import { submitTts, TtsSchema } from "@/lib/jobs/submit";

export const POST = route(async (req: Request) => json({ resource: await submitTts(await readJson(req, TtsSchema)) }));
