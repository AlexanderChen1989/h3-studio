import { describe, expect, it } from "vitest";
import { refTagList, refVoices } from "./ref-voices";
import type { Resource } from "./types";

const R = (id: string, type: Resource["type"]) => ({ id, type, status: "ready", name: `${id}.x` }) as Resource;
const pool = new Map([
  ["img1", R("img1", "image")], ["img2", R("img2", "image")], ["img3", R("img3", "image")], ["vid", R("vid", "video")],
  ["aud1", R("aud1", "audio")], ["aud2", R("aud2", "audio")], ["vo1", R("vo1", "voice")], ["vo2", R("vo2", "voice")],
]);
const res = (id: string) => pool.get(id);

describe("refVoices (图片音色, design 2026-10-25)", () => {
  it("an image's 音色 becomes an <Audio N>, numbered with the audio references in reference order", () => {
    const rv = refVoices(["aud1", "img1", "vid", "vo2", "img2"], { img1: "vo1", img2: "vo2" }, res);
    expect(rv.audios.map((a) => [a.refId, a.kind, a.voice?.id ?? null, a.audio])).toEqual([
      ["aud1", "audio", null, 1], ["img1", "imageVoice", "vo1", 2], ["vo2", "voice", "vo2", 3],
    ]);
    expect(rv.states.img2).toMatchObject({ state: "audFull", voice: { id: "vo2" } }); // the 4th audio
    expect(rv.states.img1).toMatchObject({ state: "on", audio: 2 });
    expect([rv.audioCount, rv.total]).toEqual([3, 6]);
  });

  it("counts toward the 9 references; a 音色 that was deleted is reported, not used", () => {
    const refs = ["img1", "img2", "img3", "vid", "aud1", "aud2", "vid2", "vid3", "vid4"];
    const all = (id: string) => res(id) ?? (id.startsWith("vid") ? R(id, "video") : undefined);
    const rv = refVoices(refs, { img1: "vo2", img2: "gone" }, all);
    expect(rv.states.img1.state).toBe("totFull");
    expect(rv.states.img2.state).toBe("deleted");
    expect(rv.audios.map((a) => a.refId)).toEqual(["aud1", "aud2"]);
    expect([rv.audioCount, rv.total]).toEqual([2, 9]);
  });

  it("ignores bindings of references that are gone or not pictures", () => {
    const rv = refVoices(["img1", "aud1"], { img9: "vo1", aud1: "vo1" }, res);
    expect(rv.states).toEqual({});
    expect(rv.audios.map((a) => a.refId)).toEqual(["aud1"]);
  });
});

describe("refTagList", () => {
  it("tags each reference in @N order: pictures and videos counted by kind, audio by its <Audio N>", () => {
    const rv = refVoices(["aud1", "img1", "vid", "vo2", "img2"], { img1: "vo1" }, res);
    expect(refTagList(["aud1", "img1", "vid", "vo2", "img2"], rv, res)).toEqual(["<Audio 1>", "<Picture 1>", "<Video 1>", "<Audio 3>", "<Picture 2>"]);
  });
});
