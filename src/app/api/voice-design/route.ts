import { json, readJson, route } from "@/lib/http";
import { submitVoiceDesign, VoiceDesignSchema } from "@/lib/jobs/submit";

/** AI 设计音色 (design 2026-10-24): queue three Drama 3 candidates for a description; poll GET /api/voice-design/:id. */
export const POST = route(async (req: Request) => json({ job: await submitVoiceDesign(await readJson(req, VoiceDesignSchema)) }));
