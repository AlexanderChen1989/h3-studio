import { describe, expect, it } from "vitest";
import * as repo from "@/lib/repo";
import type { Job } from "@/lib/types";
import { useTempDataDir } from "@/test/env";
import { call, userCookie } from "@/test/routes";
import * as state from "./state/route";

useTempDataDir();
let n = 0;
function ended(ownerId: string, status: Job["status"], finishedAt: number | null, error: string | null = null): string {
  const j = repo.createJob({ kind: "segment", targetId: "sg_x", promptId: `p${++n}`, status: "queued", samplerNode: null, workflowName: "wf", label: `片段 ${n}`, whereLabel: "雨夜追踪", remoteInputs: [], meta: {} });
  repo.updateJob(j.id, { ownerId, status, finishedAt, error });
  return j.id;
}

describe("AppState.history (任务 · 最近)", () => {
  it("lists the scope's jobs that ended in the last 3 days, latest first, at most 30", async () => {
    const { user: su, cookie } = userCookie("su@x.cn");
    const { user: chen } = userCookie("chen@x.cn");
    const now = Date.now();
    const ids = Array.from({ length: 31 }, (_, i) => ended(su.id, i % 2 ? "error" : "success", now - i * 60_000, i % 2 ? "ComfyUI 节点超时" : null));
    ended(su.id, "cancelled", now - 4 * 86_400_000); // too old
    const other = ended(chen.id, "success", now);
    ended(su.id, "queued", null); // still waiting
    const h = (await call(state.GET, { method: "GET", cookie })).body.history;
    expect(h).toHaveLength(30);
    expect(h.map((x: { id: string }) => x.id)).toEqual(ids.slice(0, 30));
    expect(h[1]).toEqual({ id: ids[1], kind: "segment", label: "片段 2", whereLabel: "雨夜追踪", targetId: "sg_x", status: "error", error: "ComfyUI 节点超时", finishedAt: now - 60_000, ownerId: su.id });
    // An admin viewing 全部 sees everyone's.
    expect((await call(state.GET, { method: "GET" })).body.history[0].id).toBe(other);
  });
});
