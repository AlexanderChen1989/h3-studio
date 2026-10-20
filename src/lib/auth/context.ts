import { AsyncLocalStorage } from "node:async_hooks";
import type { User } from "../types";

/**
 * The signed-in user of the request being handled, set by route() once the session checks out; `scope` is the
 * h3v_scope cookie (an admin's 查看范围), if any.
 */
export type AuthContext = { user: User; token: string; scope?: string | null };
const als = new AsyncLocalStorage<AuthContext>();

export class AuthRequired extends Error {
  constructor() {
    super("请先登录");
  }
}
export const withAuth = <T>(ctx: AuthContext, fn: () => T): T => als.run(ctx, fn);
export const maybeUser = (): User | null => als.getStore()?.user ?? null;
export const currentToken = (): string | null => als.getStore()?.token ?? null;
export const requestedScope = (): string | null => als.getStore()?.scope ?? null;
/**
 * Runs `fn` as background work, outside any request: what it starts (sockets, timers, the job tracker) does not act as
 * the user whose request happened to start it.
 */
export const outsideAuth = <T>(fn: () => T): T => als.exit(fn);
/** The request's user; outside a signed-in request it throws (route() answers 401). */
export function currentUser(): User {
  const u = maybeUser();
  if (!u) throw new AuthRequired();
  return u;
}
