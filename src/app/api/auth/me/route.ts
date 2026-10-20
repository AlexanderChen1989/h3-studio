import { json, requestAuth, route } from "@/lib/http";
import { countUsers } from "@/lib/repo";

export const dynamic = "force-dynamic";
/** Who is signed in, and whether the first admin still has to be created (/setup). Public: the login pages ask it. */
export const GET = route(async (req: Request) => json({ needsSetup: countUsers() === 0, user: requestAuth(req)?.user ?? null }), { public: true });
