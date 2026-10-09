import { describe, expect, it } from "vitest";
import { pastedFiles } from "./paste";

const file = (name: string, type = "") => new File(["x"], name, { type });
const at = new Date(2026, 9, 10, 15, 30, 12);

describe("pastedFiles", () => {
  it("names a pasted screenshot after the moment it was pasted", () => {
    const out = pastedFiles([file("image.png", "image/png")], at);
    expect(out.map((f) => f.name)).toEqual(["粘贴_20261010-153012.png"]);
    expect(out[0].type).toBe("image/png");
  });
  it("numbers several clipboard images pasted at once", () => {
    const out = pastedFiles([file("image.png", "image/png"), file("image.jpeg", "image/jpeg")], at);
    expect(out.map((f) => f.name)).toEqual(["粘贴_20261010-153012.png", "粘贴_20261010-153012_2.jpg"]);
  });
  it("keeps the names of files copied from Finder", () => {
    expect(pastedFiles([file("雨夜.mov", "video/quicktime"), file("台词.wav", "audio/wav")], at).map((f) => f.name)).toEqual(["雨夜.mov", "台词.wav"]);
  });
  it("gives a nameless clipboard image an extension from its type", () => {
    expect(pastedFiles([file("", "image/webp")], at).map((f) => f.name)).toEqual(["粘贴_20261010-153012.webp"]);
  });
  it("leaves what it cannot place for the upload to reject", () => {
    expect(pastedFiles([file("notes.txt", "text/plain")], at).map((f) => f.name)).toEqual(["notes.txt"]);
  });
});
