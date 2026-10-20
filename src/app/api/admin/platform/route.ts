import { json, readJson, route } from "@/lib/http";
import * as repo from "@/lib/repo";

/** The ComfyUI address every user's jobs go to. */
export const PUT = route(async (req: Request) => json({ platform: repo.savePlatform(await readJson(req, repo.PlatformSchema)) }), { admin: true });
