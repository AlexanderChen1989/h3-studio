import { route } from "@/lib/http";
import { getAppState } from "@/lib/state";
import { stateBody } from "@/lib/state-body";
import { parseHave } from "@/lib/state-sync";

export const dynamic = "force-dynamic";
/** `?have=` the content tags the client holds: unchanged collections are left out (see state-sync). */
export const GET = route(async (req: Request) =>
  new Response(stateBody(getAppState(), parseHave(new URL(req.url).searchParams.get("have"))), { headers: { "content-type": "application/json" } }));
