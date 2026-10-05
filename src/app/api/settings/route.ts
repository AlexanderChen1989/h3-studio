import { json, readJson, route } from "@/lib/http";
import { maskSettings, saveSettings, SettingsSchema } from "@/lib/repo";
import type { Settings } from "@/lib/types";

export const PUT = route(async (req: Request) => json({ settings: maskSettings(saveSettings((await readJson(req, SettingsSchema)) as Settings)) }));
