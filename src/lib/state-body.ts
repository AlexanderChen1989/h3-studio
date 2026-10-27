import { createHash } from "node:crypto";
import { CONTENT_KEYS, type StateTags } from "./state-sync";

const CONTENT: ReadonlySet<string> = new Set(CONTENT_KEYS);
const tagOf = (json: string): string => createHash("sha1").update(json).digest("base64url").slice(0, 12);

/** The /api/state JSON: every live key, each content collection the client does not hold yet (`have`), and the tags. */
export function stateBody(state: object, have: StateTags): string {
  const parts: string[] = [];
  const tags: Record<string, string> = {};
  for (const [k, v] of Object.entries(state)) {
    const json = JSON.stringify(v);
    if (json === undefined) continue;
    if (CONTENT.has(k)) {
      tags[k] = tagOf(json);
      if (have[k as keyof StateTags] === tags[k]) continue;
    }
    parts.push(`${JSON.stringify(k)}:${json}`);
  }
  parts.push(`"tags":${JSON.stringify(tags)}`);
  return `{${parts.join(",")}}`;
}

/** A running job as polled: without its prompts (~8 KB each, never read by the client, which has the takes'). */
export function slimJob<J extends { meta: object }>(j: J): J {
  const { prompt: _prompt, sentPrompt: _sent, ...meta } = j.meta as Record<string, unknown>;
  return { ...j, meta };
}
