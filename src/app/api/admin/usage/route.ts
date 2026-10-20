import { json, route } from "@/lib/http";
import { CN_OFFSET, dayStart, monthStart } from "@/lib/quota";
import * as repo from "@/lib/repo";

/** 用量统计 (design v29): this month's totals and per-user usage, and everyone's video seconds over the last 14 days. */
export const GET = route(async () => {
  const now = Date.now();
  const since = monthStart(now);
  const byUser = repo.usageByUser(since);
  const users = repo.listUsers().map((user) => ({ user, ...(byUser.get(user.id) ?? { videoSec: 0, images: 0, tasks: 0, failed: 0 }) }));
  // Totals count every owner, accounts deleted since included, so they agree with the 14-day chart.
  const totals = [...byUser.values()].reduce((t, u) => ({ videoSec: t.videoSec + u.videoSec, images: t.images + u.images, tasks: t.tasks + u.tasks, failed: t.failed + u.failed }), { videoSec: 0, images: 0, tasks: 0, failed: 0 });
  const first = dayStart(now) - 13 * 86_400_000;
  const daily = repo.dailyVideoSec(first, 14).map((videoSec, i) => {
    const d = new Date(first + i * 86_400_000 + CN_OFFSET);
    return { day: `${d.getUTCMonth() + 1}/${d.getUTCDate()}`, videoSec };
  });
  return json({ since, totals, users, daily });
}, { admin: true });
