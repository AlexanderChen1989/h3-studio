import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { withAuth } from "@/lib/auth/context";
import { setComfyClientFactory } from "@/lib/comfy/client";
import { resetTrackerForTests } from "@/lib/comfy/tracker";
import * as repo from "@/lib/repo";
import { useTempDataDir } from "@/test/env";
import { FakeComfy } from "@/test/fake-comfy";
import { makeAudio, makeImage } from "@/test/media-fixtures";
import { call, uploadFixture, userCookie } from "@/test/routes";
import * as genImage from "./generate/image/route";
import * as preview from "./jobs/[id]/preview/route";
import * as packRes from "./packs/[id]/resources/route";
import * as pack from "./packs/[id]/route";
import * as packs from "./packs/route";
import * as exportCancel from "./exports/[id]/cancel/route";
import * as cancel from "./queue/cancel/route";
import * as resDelete from "./resources/delete/route";
import * as resource from "./resources/[id]/route";
import * as segGenerate from "./segments/[id]/generate/route";
import * as segDuplicate from "./segments/[id]/duplicate/route";
import * as segMove from "./segments/[id]/move/route";
import * as segment from "./segments/[id]/route";
import * as takeWorkflow from "./takes/[id]/workflow/route";
import * as state from "./state/route";
import * as video from "./videos/[id]/route";
import * as videoSegments from "./videos/[id]/segments/route";
import * as videos from "./videos/route";
import * as packVoices from "./packs/[id]/voices/route";

const dir = useTempDataDir();
let fake: FakeComfy;
beforeEach(() => { fake = new FakeComfy(); setComfyClientFactory(() => fake.asClient()); resetTrackerForTests(); });

/** Su's pack (with an image), video (with a segment) and voice, made through the API as Su. */
async function suContent() {
  const su = userCookie("su@x.cn");
  const p = (await call(packs.POST, { body: {}, cookie: su.cookie })).body.pack;
  const up = await uploadFixture(makeImage(path.join(dir(), "a.png"), "640x360"), "a.png", su.cookie);
  const img = (await call(packRes.POST, { params: { id: p.id }, body: { uploads: [up] }, cookie: su.cookie })).body.resources[0];
  const { video: v, segment: s } = (await call(videos.POST, { cookie: su.cookie })).body;
  const vu = await uploadFixture(makeAudio(path.join(dir(), "v.wav"), 3), "v.wav", su.cookie);
  const vo = (await call(packVoices.POST, { params: { id: p.id }, body: { ...vu, name: "旁白", desc: "沉稳的男声", text: "你好" }, cookie: su.cookie })).body.resource;
  return { su, pack: p, img, video: v, seg: s, voice: vo };
}
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("content ownership", () => {
  it("each user's workbench lists only their own packs, resources (音色 too), videos and segments", async () => {
    const c = await suContent();
    expect(c.pack.ownerId).toBe(c.su.user.id);
    const chen = userCookie("chen@x.cn");
    await call(packs.POST, { body: { name: "陈默的包" }, cookie: chen.cookie });
    const mine = (await call(state.GET, { method: "GET", cookie: c.su.cookie })).body;
    expect(ids(mine.packs)).toEqual([c.pack.id]);
    expect(ids(mine.resources).sort()).toEqual([c.img.id, c.voice.id].sort());
    expect(ids(mine.videos)).toEqual([c.video.id]);
    expect(ids(mine.segments)).toEqual([c.seg.id]);
    const theirs = (await call(state.GET, { method: "GET", cookie: chen.cookie })).body;
    expect(theirs.packs.map((p: { name: string }) => p.name)).toEqual(["陈默的包"]);
    expect([theirs.resources, theirs.videos, theirs.segments]).toEqual([[], [], []]);
  });

  it("someone else's content is 不存在 (404) to an ordinary user, read or write", async () => {
    const c = await suContent();
    const { cookie } = userCookie("chen@x.cn");
    const tries = [
      call(pack.PATCH, { method: "PATCH", params: { id: c.pack.id }, body: { name: "x" }, cookie }),
      call(pack.DELETE, { method: "DELETE", params: { id: c.pack.id }, cookie }),
      call(resource.PATCH, { method: "PATCH", params: { id: c.img.id }, body: { description: "x" }, cookie }),
      call(video.PATCH, { method: "PATCH", params: { id: c.video.id }, body: { name: "x" }, cookie }),
      call(videoSegments.POST, { params: { id: c.video.id }, cookie }),
      call(segment.PATCH, { method: "PATCH", params: { id: c.seg.id }, body: { prompt: "x" }, cookie }),
      call(segGenerate.POST, { params: { id: c.seg.id }, body: {}, cookie }),
      call(segDuplicate.POST, { params: { id: c.seg.id }, cookie }),
      call(segMove.POST, { params: { id: c.seg.id }, body: { by: 1 }, cookie }),
      call(resource.DELETE, { method: "DELETE", params: { id: c.voice.id }, cookie }),
    ];
    for (const r of await Promise.all(tries)) expect(r.status).toBe(404);
    // Ids in a request body count too: their image cannot be a reference, a subject or deleted in bulk.
    const own = (await call(packs.POST, { body: {}, cookie })).body.pack;
    const edit = (refId: string) => call(genImage.POST, { body: { packId: own.id, workflow: "edit", refIds: [refId], prompt: "x", count: 1, size: { mode: "preset", ratio: "src", mp: 1 } }, cookie });
    const [theirs, missing] = [await edit(c.img.id), await edit("rs_missing")];
    expect(theirs).toEqual(missing); // the same answer as for an id that does not exist
    expect(theirs.status).toBeGreaterThanOrEqual(400);
    const { video: mine } = (await call(videos.POST, { cookie })).body;
    expect((await call(resDelete.POST, { body: { ids: [c.img.id] }, cookie })).body.deleted).toBe(0);
    expect(repo.getPack(c.pack.id)).toMatchObject({ name: c.pack.name });
    expect(repo.getResource(c.img.id)).toBeDefined();
    expect(fake.queued).toHaveLength(0);
  });

  it("someone else's 工作流 JSON is 不存在 (404)", async () => {
    const c = await suContent();
    repo.saveWorkflowGraph("jb_1", {});
    const t = repo.createTake({ segmentId: c.seg.id, jobId: "jb_1", file: "files/segments/a.mp4", thumb: null, prompt: "p", mode: "text", model: "fast", durationSec: 5, genRatio: null, genRes: null, genDims: null, genSig: null, seed: 1, createdAt: 1, workflowGraph: "jb_1" });
    expect((await call(takeWorkflow.GET, { method: "GET", params: { id: t.id }, cookie: c.su.cookie })).status).toBe(200);
    expect((await call(takeWorkflow.GET, { method: "GET", params: { id: t.id }, cookie: userCookie("chen@x.cn").cookie })).status).toBe(404);
  });

  it("an admin may open and change anyone's content", async () => {
    const c = await suContent();
    const r = await call(pack.PATCH, { method: "PATCH", params: { id: c.pack.id }, body: { name: "管理员改的" } });
    expect(r.status).toBe(200);
    expect(r.body.pack.name).toBe("管理员改的");
  });

  it("an admin lists their own content, everyone's or one user's (h3v_scope); an ordinary user cannot widen theirs", async () => {
    const c = await suContent();
    const admin = userCookie("boss@x.cn", "admin");
    const p = (await call(packs.POST, { body: { name: "管理员的包" }, cookie: admin.cookie })).body.pack;
    const as = async (cookie: string, scope?: string) => (await call(state.GET, { method: "GET", cookie: scope ? `${cookie}; h3v_scope=${scope}` : cookie })).body;
    expect(ids((await as(admin.cookie)).packs)).toEqual([p.id]);
    expect(ids((await as(admin.cookie, "me")).packs)).toEqual([p.id]);
    const all = await as(admin.cookie, "all");
    expect(ids(all.packs).sort()).toEqual([c.pack.id, p.id].sort());
    expect(all.owners).toMatchObject({ [c.su.user.id]: "su", [admin.user.id]: "boss" });
    const one = await as(admin.cookie, c.su.user.id);
    expect([ids(one.packs), ids(one.videos), ids(one.resources).sort()]).toEqual([[c.pack.id], [c.video.id], [c.img.id, c.voice.id].sort()]);
    expect(one.scope).toBe(c.su.user.id);
    const su = await as(c.su.cookie, "all");
    expect([ids(su.packs), su.scope, su.owners]).toEqual([[c.pack.id], "me", {}]);
  });

  it("deleting your own resource or segment stops the jobs writing into it, whoever started them", async () => {
    const c = await suContent();
    const admin = repo.getUserByEmail("test-admin@h3v.local") ?? userCookie("test-admin@h3v.local", "admin").user;
    const gen = repo.createResource({ packId: c.pack.id, type: "image", source: "comfy", name: "生成_01.png", status: "generating" });
    const byAdmin = withAuth({ user: admin, token: "t" }, () => repo.createJob({ kind: "image", targetId: gen.id, promptId: "pa", status: "queued", samplerNode: null, workflowName: "w", label: "l", whereLabel: "w", remoteInputs: [], meta: {} }));
    repo.updateResource(gen.id, { jobId: byAdmin.id });
    expect((await call(resource.DELETE, { method: "DELETE", params: { id: gen.id }, cookie: c.su.cookie })).status).toBe(200);
    expect(repo.getJob(byAdmin.id)!.status).toBe("cancelled");
    // A 后处理 leaves its segment "done": deleting the segment still stops it.
    repo.updateSegment(c.seg.id, { status: "done" });
    const post = withAuth({ user: c.su.user, token: "t" }, () => repo.createJob({ kind: "post", targetId: c.seg.id, promptId: "pp", status: "running", samplerNode: null, workflowName: "后处理", label: "l", whereLabel: "w", remoteInputs: [], meta: { durationSec: 5 } }));
    expect((await call(segment.DELETE, { method: "DELETE", params: { id: c.seg.id }, cookie: c.su.cookie })).status).toBe(200);
    expect(repo.getJob(post.id)!.status).toBe("cancelled");
  });

  it("an ordinary user's 终止全部 stops only their own jobs", async () => {
    const su = userCookie("su@x.cn"), chen = userCookie("chen@x.cn");
    const job = (u: typeof su) => withAuth({ user: u.user, token: "t" }, () => repo.createJob({ kind: "image", targetId: "rs_x", promptId: `p_${u.user.id}`, status: "queued", samplerNode: null, workflowName: "w", label: "l", whereLabel: "w", remoteInputs: [], meta: {} }));
    const a = job(su), b = job(chen);
    expect((await call(cancel.POST, { body: { all: true }, cookie: chen.cookie })).status).toBe(200);
    expect(repo.getJob(a.id)!.status).toBe("queued");
    expect(repo.getJob(b.id)!.status).toBe("cancelled");
    expect((await call(cancel.POST, { body: { jobId: a.id }, cookie: chen.cookie })).status).toBe(404);
    expect((await call(preview.GET, { method: "GET", params: { id: a.id }, cookie: chen.cookie })).body).toEqual({ error: "任务不存在" });
    expect((await call(state.GET, { method: "GET", cookie: su.cookie })).body.jobs.map((j: { id: string }) => j.id)).toEqual([a.id]);
  });

  it("全部终止 · mine stops only the caller's own jobs, even for an admin viewing 全部 (mobile round 3)", async () => {
    const su = userCookie("su@x.cn"), admin = userCookie("boss@x.cn", "admin");
    const job = (u: typeof su) => withAuth({ user: u.user, token: "t" }, () => repo.createJob({ kind: "image", targetId: "rs_x", promptId: `p_${u.user.id}`, status: "queued", samplerNode: null, workflowName: "w", label: "l", whereLabel: "w", remoteInputs: [], meta: {} }));
    const a = job(su), b = job(admin);
    expect((await call(cancel.POST, { body: { all: true, mine: true }, cookie: `${admin.cookie}; h3v_scope=all` })).status).toBe(200);
    expect(repo.getJob(b.id)!.status).toBe("cancelled");
    expect(repo.getJob(a.id)!.status).toBe("queued");
  });

  it("someone else's export cannot be cancelled (404); its owner can (mobile round 3)", async () => {
    const c = await suContent(), chen = userCookie("chen@x.cn");
    const run = withAuth({ user: c.su.user, token: "t" }, () => repo.createExport({ id: "ex_su", videoId: c.video.id, status: "running", progress: 10, file: "exports/x.mp4" }));
    expect((await call(exportCancel.POST, { params: { id: run.id }, cookie: chen.cookie })).status).toBe(404);
    expect(repo.getExport(run.id)!.status).toBe("running");
    expect((await call(exportCancel.POST, { params: { id: run.id }, cookie: c.su.cookie })).status).toBe(200);
    expect(repo.getExport(run.id)).toMatchObject({ status: "failed", error: "已取消" });
  });
});
