import { describe, expect, it } from "vitest";
import { dimsLabel } from "@/lib/dims";
import * as repo from "@/lib/repo";
import { finalDims } from "@/lib/video-settings";
import { useTempDataDir } from "@/test/env";
import { call, testCookie, userCookie } from "@/test/routes";
import * as risk from "./[id]/memory-risk/route";

useTempDataDir();
const GiB = 2 ** 30;

describe("GET /api/segments/:id/memory-risk", () => {
  it("before 生成: warns about a segment that comparable runs on the user's ComfyUI took near the RAM limit", async () => {
    testCookie();
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const long = repo.createSegment({ videoId: v.id, mode: "ref", model: "standard", durationSec: 15 });
    const short = repo.createSegment({ videoId: v.id, mode: "ref", model: "standard", durationSec: 3 });
    const genDims = dimsLabel(finalDims(v.ratio, v.res, v.refine));
    for (const minFree of [4, 6]) {
      repo.createJob({
        kind: "segment", targetId: long.id, promptId: `p${minFree}`, status: "error", samplerNode: "sample", workflowName: "H3", label: "01", whereLabel: v.name,
        remoteInputs: [], meta: { genDims, durationSec: 15, mem: { total: 85 * GiB, minFree: minFree * GiB } }, comfyUrl: repo.templateConfig().comfyUrl,
      });
    }
    const r = await call(risk.GET, { method: "GET", params: { id: long.id } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ risk: { peakUsed: 80 * GiB, total: 85 * GiB, jobs: 2 } });
    expect((await call(risk.GET, { method: "GET", params: { id: short.id } })).body).toEqual({ risk: null });
    const { cookie } = userCookie("su@x.cn"); // not theirs
    expect((await call(risk.GET, { method: "GET", params: { id: long.id }, cookie })).status).toBe(404);
  });
});
