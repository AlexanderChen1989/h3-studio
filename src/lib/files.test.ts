import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { dataPath, extOf, mediaKind, parseRange, saveStream } from "./files";

useTempDataDir();

describe("files", () => {
  it("classifies uploads case-insensitively, rejecting unknown types", () => {
    expect(mediaKind("阿离 正面.PNG")).toBe("image");
    expect(mediaKind("clip.MOV")).toBe("video");
    expect(mediaKind("voice.m4a")).toBe("audio");
    expect(mediaKind("photo.heic")).toBeNull();
    expect(extOf("A.JPEG")).toBe(".jpeg");
  });
  it("refuses paths escaping the data dir", () => {
    expect(() => dataPath("../etc/passwd")).toThrow("非法路径");
    expect(dataPath("files/a.png")).toMatch(/files\/a\.png$/);
  });
  it("parses byte ranges", () => {
    expect(parseRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=900-", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange("bytes=2000-", 1000)).toBe("invalid");
    expect(parseRange(null, 1000)).toBeNull();
  });
  it("aborts uploads over the size limit and leaves no partial file", async () => {
    await expect(saveStream(new Blob(["hello"]).stream(), "tmp/big.bin", 3)).rejects.toThrow("500MB");
    expect(fs.existsSync(dataPath("tmp/big.bin"))).toBe(false);
  });
});
