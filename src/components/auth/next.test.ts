import { describe, expect, it } from "vitest";
import { safeNext } from "./AuthCard";

describe("safeNext", () => {
  const origin = "http://127.0.0.1:3100";
  it("keeps a path on this site, with its query", () => {
    expect(safeNext("/videos?id=vd_1", origin)).toBe("/videos?id=vd_1");
    expect(safeNext(null, origin)).toBe("/");
  });

  it("never leaves the site", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "\\\\evil.com", "https://evil.com/", "javascript:alert(1)", "/%5Cevil.com"]) {
      const to = safeNext(bad, origin);
      expect(new URL(to, origin).origin, bad).toBe(origin);
      expect(to.startsWith("/") && !to.startsWith("//") && !to.startsWith("/\\"), bad).toBe(true);
    }
  });
});
