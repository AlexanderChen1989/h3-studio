import { json, route } from "@/lib/http";
import { createVideoWithDefaults } from "@/lib/ops";

export const POST = route(async () => json(createVideoWithDefaults()));
