import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { getClientId } from "./settings";

useTempDataDir();

describe("settings", () => {
  it("keeps a stable ComfyUI client id", () => {
    expect(getClientId()).toMatch(/^h3v-/);
    expect(getClientId()).toBe(getClientId());
  });
});
