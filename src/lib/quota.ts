import { maybeUser } from "./auth/context";
import { UserError } from "./http";
import * as repo from "./repo";
import type { UsageKind, UsageTotals } from "./repo/usage";
import type { Job } from "./types";

/** Quotas run by calendar month in Asia/Shanghai (UTC+8, no daylight saving), reset on the 1st at 00:00. */
export const CN_OFFSET = 8 * 3_600_000;
export function monthStart(now = Date.now()): number {
  const d = new Date(now + CN_OFFSET);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - CN_OFFSET;
}
/** Midnight in Asia/Shanghai of the day `now` falls on. */
export const dayStart = (now = Date.now()): number => Math.floor((now + CN_OFFSET) / 86_400_000) * 86_400_000 - CN_OFFSET;

export const monthUsage = (userId: string, now = Date.now()): UsageTotals => repo.usageTotals(userId, monthStart(now));

/** What a queued or running job will cost if it succeeds: its clip's seconds, or one image; TTS is free. */
function estimate(j: Job): UsageTotals {
  if (j.kind === "segment") return { videoSec: j.meta.durationSec ?? 0, images: 0 };
  if (j.kind === "post") return { videoSec: j.meta.durationSec ?? (j.meta.sourceTakeId ? repo.getTake(j.meta.sourceTakeId)?.durationSec ?? 0 : 0), images: 0 };
  return { videoSec: 0, images: j.kind === "image" ? 1 : 0 };
}
/** Amounts held by submissions still on their way to the queue (uploads, ComfyUI), per user. */
const g = globalThis as unknown as { __h3vQuotaHolds?: Map<string, UsageTotals[]> };
const holds = (g.__h3vQuotaHolds ??= new Map<string, UsageTotals[]>());
const sum = (xs: UsageTotals[]): UsageTotals => xs.reduce((a, b) => ({ videoSec: a.videoSec + b.videoSec, images: a.images + b.images }), { videoSec: 0, images: 0 });

/** What the user's queued jobs will cost once they succeed, plus what submissions in flight hold. */
export function pendingUsage(userId: string): UsageTotals {
  return sum([...repo.listActiveJobs().filter((j) => j.ownerId === userId).map(estimate), ...(holds.get(userId) ?? [])]);
}

const UNIT = { video: { name: "视频", unit: "秒", key: "videoSec", quota: "quotaVideoSec" }, image: { name: "图片", unit: "张", key: "images", quota: "quotaImages" } } as const;

/**
 * Before queueing (design v29): this month's usage + what is queued + `amount` may not pass the signed-in user's quota,
 * else 409 with what is left — e.g. 「本月视频额度剩余 12 秒，本片段需要 15 秒」. `what` names the request (本片段 / 本次).
 * The amount is held until the returned release is called — once the job row exists, or the submission failed — so
 * submissions running at the same time cannot spend the same remainder. Outside a request nothing is limited.
 */
export function reserveQuota(kind: UsageKind, amount: number, what: string): () => void {
  const u = maybeUser();
  if (!u || amount <= 0) return () => undefined;
  const { name, unit, key, quota } = UNIT[kind];
  const limit = repo.getUser(u.id)?.[quota] ?? u[quota]; // a change by an admin applies at once
  const used = monthUsage(u.id)[key], queued = pendingUsage(u.id)[key];
  const left = Math.max(0, limit - used - queued);
  const ask = `${what}需要 ${amount} ${unit}`;
  if (amount > left && used >= limit) throw new UserError(`本月${name}额度已用完（${limit} ${unit}），${ask}`, 409);
  if (amount > left) throw new UserError(`本月${name}额度剩余 ${left} ${unit}${queued ? `（排队中的任务已预留 ${queued} ${unit}）` : ""}，${ask}`, 409);
  const hold: UsageTotals = { videoSec: kind === "video" ? amount : 0, images: kind === "image" ? amount : 0 };
  holds.set(u.id, [...(holds.get(u.id) ?? []), hold]);
  return () => {
    const rest = (holds.get(u.id) ?? []).filter((h) => h !== hold);
    if (rest.length) holds.set(u.id, rest);
    else holds.delete(u.id);
  };
}
