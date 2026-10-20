import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { withAuth } from "./auth/context";
import { monthStart, monthUsage, reserveQuota } from "./quota";
import * as repo from "./repo";
import type { User } from "./types";

useTempDataDir();
const user = (quotaVideoSec = 10, quotaImages = 2): User =>
  repo.createUser({ name: "苏晴", email: `su${Math.random()}@x.cn`, role: "user", status: "active", quotaVideoSec, quotaImages });
const job = (u: User, kind: "segment" | "image" | "post" | "tts", meta: Record<string, unknown> = {}, status: "queued" | "running" = "queued") =>
  withAuth({ user: u, token: "t" }, () => repo.createJob({ kind, targetId: "x", promptId: `p${Math.random()}`, status, samplerNode: null, workflowName: "w", label: "l", whereLabel: "w", remoteInputs: [], meta }));

describe("quota months", () => {
  it("are calendar months in Asia/Shanghai", () => {
    // 2026-11-01 00:30 in Shanghai is still October in UTC.
    expect(new Date(monthStart(Date.UTC(2026, 9, 31, 16, 30))).toISOString()).toBe("2026-10-31T16:00:00.000Z");
    expect(new Date(monthStart(Date.UTC(2026, 9, 31, 15, 30))).toISOString()).toBe("2026-09-30T16:00:00.000Z");
  });

  it("this month's usage is the user's own successful work since the 1st", () => {
    const a = user(), b = user();
    const now = Date.UTC(2026, 9, 20);
    repo.recordUsage({ userId: a.id, jobId: "j1", kind: "video", amount: 5, at: now - 86_400_000 });
    repo.recordUsage({ userId: a.id, jobId: "j2", kind: "image", amount: 1, at: now });
    repo.recordUsage({ userId: a.id, jobId: "j3", kind: "video", amount: 8, at: Date.UTC(2026, 8, 25) }); // September
    repo.recordUsage({ userId: b.id, jobId: "j4", kind: "video", amount: 15, at: now });
    expect(monthUsage(a.id, now)).toEqual({ videoSec: 5, images: 1 });
  });
});

describe("reserveQuota", () => {
  it("counts what is used, what is queued and what is asked for; refuses (409) with what is left", () => {
    const u = user(20, 2);
    repo.recordUsage({ userId: u.id, jobId: "j1", kind: "video", amount: 5, at: Date.now() });
    job(u, "segment", { durationSec: 8 }, "running");
    job(u, "tts");
    withAuth({ user: u, token: "t" }, () => {
      expect(() => reserveQuota("video", 7, "本片段")()).not.toThrow(); // released at once
      const e = (() => { try { reserveQuota("video", 8, "本片段"); } catch (x) { return x as Error & { status: number }; } })();
      expect(e?.status).toBe(409);
      expect(e?.message).toBe("本月视频额度剩余 7 秒（排队中的任务已预留 8 秒），本片段需要 8 秒");
    });
  });

  it("images count one per picture, queued ones included; post jobs reserve their take's length", () => {
    const u = user(20, 2);
    job(u, "image");
    job(u, "post", { durationSec: 10 });
    withAuth({ user: u, token: "t" }, () => {
      expect(() => reserveQuota("image", 1, "本次")()).not.toThrow();
      expect(() => reserveQuota("image", 2, "本次")).toThrow("本月图片额度剩余 1 张（排队中的任务已预留 1 张），本次需要 2 张");
      expect(() => reserveQuota("video", 11, "本次后处理")).toThrow("本月视频额度剩余 10 秒（排队中的任务已预留 10 秒），本次后处理需要 11 秒");
    });
  });

  it("holds what it allows until released, so submissions that run at the same time cannot both use the rest", () => {
    const u = user(10, 2);
    withAuth({ user: u, token: "t" }, () => {
      const release = reserveQuota("video", 8, "本片段");
      expect(() => reserveQuota("video", 5, "本片段")).toThrow("本月视频额度剩余 2 秒（排队中的任务已预留 8 秒），本片段需要 5 秒");
      release();
      release(); // twice is harmless
      reserveQuota("video", 5, "本片段")();
      expect(() => reserveQuota("video", 10, "本片段")).not.toThrow();
    });
  });

  it("an exhausted quota says so; work outside a request is not limited", () => {
    const u = user(5, 0);
    repo.recordUsage({ userId: u.id, jobId: "j", kind: "video", amount: 6, at: Date.now() });
    withAuth({ user: u, token: "t" }, () => {
      expect(() => reserveQuota("video", 5, "本片段")).toThrow("本月视频额度已用完（5 秒），本片段需要 5 秒");
      expect(() => reserveQuota("image", 1, "本次")).toThrow("本月图片额度已用完（0 张），本次需要 1 张");
    });
    expect(() => reserveQuota("video", 999, "本片段")).not.toThrow();
  });
});
