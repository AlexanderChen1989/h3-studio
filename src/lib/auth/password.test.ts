import { describe, expect, it } from "vitest";
import { hashPassword, tempPassword, verifyPassword } from "./password";

describe("passwords", () => {
  it("stores a salted scrypt hash that verifies only the same password", async () => {
    const h = await hashPassword("correct horse");
    expect(h).toMatch(/^scrypt\$16384\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(h).not.toContain("correct horse");
    expect(await verifyPassword("correct horse", h)).toBe(true);
    expect(await verifyPassword("correct horsE", h)).toBe(false);
    expect(await hashPassword("correct horse")).not.toBe(h); // a new salt every time
  });

  it("rejects anything that is not one of its hashes", async () => {
    for (const bad of ["", "plain", "scrypt$1$2$3$x$y", "bcrypt$abc"]) expect(await verifyPassword("x", bad)).toBe(false);
  });

  it("makes 10-character temporary passwords without look-alike characters", () => {
    const p = tempPassword();
    expect(p).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789]{10}$/);
    expect(tempPassword()).not.toBe(p);
  });
});
