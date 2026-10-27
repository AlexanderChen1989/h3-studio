import { describe, expect, it } from "vitest";
import { stateBody, slimJob } from "./state-body";
import { applyOverlay, haveParam, mergeState, nextTags, parseHave } from "./state-sync";

const full = (o: Record<string, unknown> = {}) => ({
  me: { id: "u1" }, usage: { videoSec: 1, images: 2 }, jobs: [{ id: "j1", progress: 10 }], history: [], exports: [], comfy: { url: "c", connected: true },
  config: { a: 1 }, packs: [{ id: "p1" }], resources: [], videos: [{ id: "v1" }], segments: [{ id: "s1", durationSec: 5 }], takes: [{ id: "t1", sentPrompt: "x".repeat(5000) }],
  subjects: [], owners: {}, scope: "me", quotaRequest: null, ...o,
});

describe("/api/state sends a collection only when it changed (slow links poll every second)", () => {
  it("sends everything with tags the first time, then only the live part", () => {
    const first = JSON.parse(stateBody(full(), {}));
    expect(first.takes).toHaveLength(1);
    expect(Object.keys(first.tags).sort()).toEqual(["config", "owners", "packs", "resources", "segments", "subjects", "takes", "videos"]);
    const again = JSON.parse(stateBody(full({ jobs: [{ id: "j1", progress: 20 }] }), first.tags));
    expect(again).not.toHaveProperty("takes");
    expect(again).not.toHaveProperty("segments");
    expect(again.jobs[0].progress).toBe(20);
    expect(again.tags).toEqual(first.tags);
  });
  it("re-sends just the collection that changed", () => {
    const first = JSON.parse(stateBody(full(), {}));
    const next = JSON.parse(stateBody(full({ segments: [{ id: "s1", durationSec: 8 }] }), first.tags));
    expect(next.segments[0].durationSec).toBe(8);
    expect(next).not.toHaveProperty("takes");
    expect(next.tags.segments).not.toBe(first.tags.segments);
  });
  it("the client keeps what was left out and drops the tags", () => {
    const prev = { ...full(), tags: undefined } as unknown as Parameters<typeof mergeState>[0];
    const merged = mergeState(prev, { jobs: [], me: { id: "u1" } } as never);
    expect(merged.takes).toBe(prev!.takes);
    expect(merged.jobs).toEqual([]);
    expect(merged).not.toHaveProperty("tags");
    expect(mergeState(null, { jobs: [] } as never)).toEqual({ jobs: [] });
  });
  it("a tag changes only together with its collection (replies may arrive out of order)", () => {
    const held = { takes: "t1", segments: "s1" };
    expect(nextTags(held, { segments: [], tags: { takes: "t1", segments: "s2" } } as never)).toEqual({ takes: "t1", segments: "s2" });
    expect(nextTags(held, { jobs: [], tags: { takes: "t9", segments: "s9" } } as never)).toEqual(held);
  });
  it("the tags travel as one query parameter", () => {
    const tags = { takes: "abc_-1", segments: "x" };
    expect(parseHave(new URL(`http://h/api/state?${haveParam(tags)}`).searchParams.get("have"))).toEqual(tags);
    expect(parseHave(null)).toEqual({});
    expect(parseHave("not json")).toEqual({});
  });
  it("running jobs leave their prompts out (the client never reads them)", () => {
    const j = slimJob({ id: "j1", meta: { prompt: "p", sentPrompt: "s", durationSec: 5, seed: 1 } });
    expect(j.meta).toEqual({ durationSec: 5, seed: 1 });
  });
});

describe("a segment edit shows at once, before the server answers", () => {
  it("pending changes sit on top of every state that arrives until they are confirmed", () => {
    const s = full() as never as Parameters<typeof applyOverlay>[0];
    const shown = applyOverlay(s, [{ id: 1, segId: "s1", patch: { durationSec: 8 } }]);
    expect(shown!.segments[0].durationSec).toBe(8);
    expect(s!.segments[0].durationSec).toBe(5);
    expect(applyOverlay(s, [])).toBe(s);
    expect(applyOverlay(null, [{ id: 1, segId: "s1", patch: {} }])).toBeNull();
  });
});
