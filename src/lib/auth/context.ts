import { AsyncLocalStorage } from "node:async_hooks";
import type { User } from "../types";

/** The signed-in user of the request being handled, set by route() once the session checks out. */
export type AuthContext = { user: User; token: string };
const als = new AsyncLocalStorage<AuthContext>();

export class AuthRequired extends Error {
  constructor() {
    super("请先登录");
  }
}
export const withAuth = <T>(ctx: AuthContext, fn: () => T): T => als.run(ctx, fn);
export const maybeUser = (): User | null => als.getStore()?.user ?? null;
export const currentToken = (): string | null => als.getStore()?.token ?? null;
/** The request's user; outside a signed-in request it throws (route() answers 401). */
export function currentUser(): User {
  const u = maybeUser();
  if (!u) throw new AuthRequired();
  return u;
}
