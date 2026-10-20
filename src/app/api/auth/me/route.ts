import { json, requestAuth, route } from "@/lib/http";
import { monthUsage } from "@/lib/quota";
import { countUsers } from "@/lib/repo";

export const dynamic = "force-dynamic";
/**
 * Who is signed in with this month's usage (for the avatar menu outside the workbench), and whether the first admin
 * still has to be created (/setup). Public: the login pages ask it.
 */
export const GET = route(async (req: Request) => {
  const user = requestAuth(req)?.user ?? null;
  return json({ needsSetup: countUsers() === 0, user, usage: user ? monthUsage(user.id) : null });
}, { public: true });
