import { describe, expect, it } from "vitest";
import { buildQwenImage } from "./qwen-image";

describe("buildQwenImage", () => {
  it("t2i uses the plain model and an explicit latent", () => {
    const { workflow: wf, samplerNode } = buildQwenImage({ prompt: "雨夜街口", width: 1344, height: 736, seed: 5, outputPrefix: "h3v/jb_2" });
    expect(samplerNode).toBe("sample");
    expect(wf.sample.inputs).toMatchObject({ model: ["model", 0], seed: 5, steps: 25, cfg: 1, sampler_name: "euler", scheduler: "simple" });
    expect(wf.latent.inputs).toMatchObject({ width: 1344, height: 736 });
    expect(wf.cache).toBeUndefined();
  });
  it("edit wires refs through the Qwen 2.1 cache", () => {
    const { workflow: wf } = buildQwenImage({ prompt: "<image1> 换上 <image2>", width: 1024, height: 1024, seed: 1, outputPrefix: "p", referenceImageNames: ["a.png", "b.png"] });
    expect(wf.sample.inputs.model).toEqual(["cache", 0]);
    expect(wf.encode.inputs["images.image_1"]).toEqual(["ref1", 0]);
    expect(wf.encode.inputs["images.image_2"]).toEqual(["ref2", 0]);
    expect(wf.encode.inputs.vae).toEqual(["vae", 0]);
  });
  it("rejects invalid sizes and too many refs", () => {
    expect(() => buildQwenImage({ prompt: "x", width: 2560, height: 1440, seed: 1, outputPrefix: "p" })).toThrow("2.4");
    expect(() => buildQwenImage({ prompt: "x", width: 1024, height: 1024, seed: 1, outputPrefix: "p", referenceImageNames: ["1", "2", "3", "4"] })).toThrow("3");
  });
});
