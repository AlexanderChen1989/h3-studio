import { afterEach, describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { getClientId, getPlatform, savePlatform } from "./settings";

useTempDataDir();
const env = process.env.COMFY_URL;
afterEach(() => { process.env.COMFY_URL = env; });

describe("platform settings", () => {
  it("the ComfyUI address comes from COMFY_URL until an admin saves one", () => {
    process.env.COMFY_URL = "http://10.0.0.5:8188";
    expect(getPlatform()).toEqual({ comfyUrl: "http://10.0.0.5:8188" });
    savePlatform({ comfyUrl: "http://100.64.0.16:8288" });
    expect(getPlatform()).toEqual({ comfyUrl: "http://100.64.0.16:8288" });
    expect(() => savePlatform({ comfyUrl: "not a url" })).toThrow();
  });
  it("keeps a stable ComfyUI client id", () => {
    expect(getClientId()).toMatch(/^h3v-/);
    expect(getClientId()).toBe(getClientId());
  });
});
