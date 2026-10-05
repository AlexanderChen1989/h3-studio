import { json, route } from "@/lib/http";
import { getAppState } from "@/lib/state";

export const dynamic = "force-dynamic";
export const GET = route(async () => json(getAppState()));
