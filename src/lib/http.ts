import { ZodError, type ZodType } from "zod";
import { AuthRequired, withAuth, type AuthContext } from "./auth/context";
import { ComfyError } from "./comfy/client";
import { dlog } from "./log";
import { sessionUser } from "./repo/sessions";

export class UserError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const json = (data: unknown, status = 200): Response => Response.json(data, { status });

export const SESSION_COOKIE = "h3v_session";
export function cookieValue(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
export const SCOPE_COOKIE = "h3v_scope";
/** The active user behind the request's session cookie, with the token and the 查看范围 cookie. */
export function requestAuth(req: Request): AuthContext | null {
  const token = cookieValue(req, SESSION_COOKIE);
  const user = token ? sessionUser(token) : null;
  return user && token ? { user, token, scope: cookieValue(req, SCOPE_COOKIE) } : null;
}
const COOKIE_ATTRS = "Path=/; HttpOnly; SameSite=Lax";
/**
 * The response to a login: the session cookie. The browser keeps it as long as it allows (400 days); the session itself
 * ends server-side after 30 days without use, so an active user is never signed out by the cookie running out.
 */
export function withSession(res: Response, token: string): Response {
  res.headers.append("set-cookie", `${SESSION_COOKIE}=${token}; ${COOKIE_ATTRS}; Max-Age=${400 * 86_400}`);
  return res;
}
export function clearSession(res: Response): Response {
  res.headers.append("set-cookie", `${SESSION_COOKIE}=; ${COOKIE_ATTRS}; Max-Age=0`);
  return res;
}
/** A browser write from another site carries its own Origin; same-site requests and non-browser clients pass. */
function crossSite(req: Request): boolean {
  if (req.method === "GET" || req.method === "HEAD") return false;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).host !== (req.headers.get("host") ?? new URL(req.url).host); } catch { return true; }
}

/**
 * Every API handler runs through here: it signs the request in from its session cookie (401 without one), holds a user
 * who must change their password to the routes that allow it, keeps `admin` routes to admins and refuses cross-site
 * writes. `public` routes (login, setup, invites) skip the session.
 */
export type RouteOpts = { public?: boolean; admin?: boolean; allowPasswordChange?: boolean };
export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response> | Response, opts: RouteOpts = {}) {
  return async (...args: A): Promise<Response> => {
    const req = args[0] instanceof Request ? args[0] : null;
    const fail = (message: string, status: number, code?: string): Response => {
      // An invite link's path is its secret: the log shows that it was one, not which.
      const where = req ? `${req.method} ${new URL(req.url).pathname.replace(/^(\/api\/auth\/invite\/)[^/]+/, "$1…")}` : "?";
      dlog("api", `${where} → ${status} ${message}`);
      return json(code ? { error: message, code } : { error: message }, status);
    };
    try {
      if (req && crossSite(req)) return fail("拒绝了来自其他网站的请求", 403);
      if (opts.public) return await fn(...args);
      const auth = req ? requestAuth(req) : null;
      if (!auth) return fail("请先登录", 401);
      if (auth.user.mustChangePassword && !opts.allowPasswordChange) return fail("请先修改密码", 403, "must_change_password");
      if (opts.admin && auth.user.role !== "admin") return fail("仅管理员可以操作", 403);
      return await withAuth(auth, () => fn(...args));
    } catch (e) {
      if (e instanceof AuthRequired) return fail(e.message, 401);
      if (e instanceof UserError) return fail(e.message, e.status);
      if (e instanceof ZodError) return fail(e.issues[0]?.message ?? "参数错误", 400);
      if (e instanceof ComfyError) return fail(e.message, 503);
      console.error(e);
      return json({ error: (e as Error).message || "服务器错误" }, 500);
    }
  };
}

export async function readJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  return schema.parse(await req.json().catch(() => ({})));
}
