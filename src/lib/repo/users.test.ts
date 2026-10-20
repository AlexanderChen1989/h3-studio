import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { getDb } from "../db";
import { sessions } from "../db/schema";
import * as repo from "./index";

useTempDataDir();
const DAY = 86_400_000;
const admin = () => repo.createUser({ name: "林舟", email: "Lin.Zhou@Example.com", role: "admin", status: "active", passwordHash: "scrypt$x" });

describe("users", () => {
  it("keys accounts by lower-case email and never hands out the password hash", () => {
    const u = admin();
    expect(u).toMatchObject({ name: "林舟", email: "lin.zhou@example.com", role: "admin", status: "active", mustChangePassword: false, quotaVideoSec: 300, quotaImages: 200, lastLoginAt: null });
    expect(u).not.toHaveProperty("passwordHash");
    expect(repo.getUserByEmail("LIN.ZHOU@example.com")?.id).toBe(u.id);
    expect(repo.userPasswordHash(u.id)).toBe("scrypt$x");
    expect(repo.countUsers()).toBe(1);
    expect(() => admin()).toThrow(); // one account per email
  });
});

describe("sessions", () => {
  it("stores only the token's hash and finds the active user by the token", () => {
    const u = admin();
    const token = repo.createSession(u.id, 1_000);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = getDb().select().from(sessions).all();
    expect(rows).toEqual([expect.objectContaining({ id: createHash("sha256").update(token).digest("hex"), userId: u.id, expiresAt: 1_000 + 30 * DAY })]);
    expect(repo.sessionUser(token, 2_000)?.id).toBe(u.id);
    expect(repo.sessionUser("nope", 2_000)).toBeNull();
  });

  it("slides the expiry at most hourly, ends at expiry, and ends when the account is disabled", () => {
    const u = admin();
    const token = repo.createSession(u.id, 0);
    repo.sessionUser(token, 30 * 60_000);
    expect(getDb().select().from(sessions).get()!.expiresAt).toBe(30 * DAY); // under an hour: untouched
    repo.sessionUser(token, 2 * 3_600_000);
    expect(getDb().select().from(sessions).get()!.expiresAt).toBe(2 * 3_600_000 + 30 * DAY);
    expect(repo.sessionUser(token, 2 * 3_600_000 + 30 * DAY + 1)).toBeNull();
    expect(getDb().select().from(sessions).all()).toHaveLength(0); // expired sessions are removed
    const t2 = repo.createSession(u.id, 0);
    repo.updateUser(u.id, { status: "disabled" });
    expect(repo.sessionUser(t2, 1)).toBeNull();
    repo.updateUser(u.id, { status: "active" });
    expect(repo.sessionUser(t2, 2)).toBeNull(); // a disabled account's sessions are gone, not paused
  });

  it("logs out one session, or every session of a user but one", () => {
    const u = admin();
    const a = repo.createSession(u.id, 0), b = repo.createSession(u.id, 0), c = repo.createSession(u.id, 0);
    repo.deleteSession(a);
    expect(repo.sessionUser(a, 1)).toBeNull();
    repo.deleteUserSessions(u.id, b);
    expect(repo.sessionUser(b, 1)?.id).toBe(u.id);
    expect(repo.sessionUser(c, 1)).toBeNull();
    repo.deleteUserSessions(u.id);
    expect(repo.sessionUser(b, 1)).toBeNull();
  });
});

describe("ownership of new content", () => {
  it("records the signed-in user as the owner of packs, voices, videos and jobs; none outside a request", async () => {
    const { withAuth } = await import("../auth/context");
    const { getDb } = await import("../db");
    const { jobs, voices } = await import("../db/schema");
    const u = admin();
    const made = withAuth({ user: u, token: "t" }, () => ({
      pack: repo.createPack(),
      video: repo.createVideo({ name: "v", ratio: "16:9", res: "720P" }),
      voice: repo.createVoice({ name: "旁白", lang: "zh", refFile: "files/voices/a.wav", refText: "你好", durationSec: 3, peaks: [] }),
      job: repo.createJob({ kind: "image", targetId: "rs_x", promptId: "p", status: "queued", samplerNode: null, workflowName: "w", label: "l", whereLabel: "w", remoteInputs: [], meta: {} }),
    }));
    expect(repo.getPackOwner(made.pack.id)).toBe(u.id);
    expect(repo.getVideoOwner(made.video.id)).toBe(u.id);
    expect(getDb().select().from(voices).get()!.ownerId).toBe(u.id);
    expect(getDb().select().from(jobs).get()!.ownerId).toBe(u.id);
    expect(repo.getPackOwner(repo.createPack().id)).toBeNull();
  });
});
