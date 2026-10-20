import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "./proxy";

const at = (url: string, cookie?: string) => proxy(new NextRequest(url, { headers: cookie ? { cookie } : {} }));

describe("proxy", () => {
  it("sends a page request without a session cookie to the login page, keeping where it was going", () => {
    const r = at("http://studio.local/?v=video&id=vd_1");
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe("http://studio.local/login?next=%2F%3Fv%3Dvideo%26id%3Dvd_1");
  });
  it("lets a request with a session cookie through (the API checks it for real)", () => {
    expect(at("http://studio.local/admin", "h3v_session=abc").headers.get("x-middleware-next")).toBe("1");
  });
  it("leaves the API, Next assets and the sign-in pages alone", () => {
    const m = new RegExp(`^${config.matcher[0].replace("/((?!", "/(?!(?:").replace(").*)", ")).*")}$`);
    for (const p of ["/api/state", "/_next/static/x.js", "/login", "/setup", "/invite/abc", "/favicon.ico"]) expect(m.test(p)).toBe(false);
    for (const p of ["/", "/admin", "/password"]) expect(m.test(p)).toBe(true);
  });
});
