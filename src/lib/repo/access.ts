import { maybeUser, requestedScope } from "../auth/context";
import { getUser } from "./users";

/**
 * Whether the signed-in user may open content owned by `ownerId` (design v29): their own, anything for an admin, and
 * anything outside a request (the job tracker, exports, scripts). Hidden content reads as missing, so routes answer 404.
 */
export function visible(ownerId: string | null | undefined): boolean {
  const u = maybeUser();
  return !u || u.role === "admin" || (!!ownerId && ownerId === u.id);
}

/** What the workbench lists (查看范围): "me", or for an admin "all" or one user's id from the h3v_scope cookie. */
export function viewScope(): string {
  const u = maybeUser();
  const s = requestedScope();
  if (!u || u.role !== "admin" || !s || s === "me" || s === u.id) return "me";
  return s === "all" || getUser(s) ? s : "me";
}

/** Whether content owned by `ownerId` is listed in the current 查看范围; everything outside a request. */
export function inScope(ownerId: string | null | undefined): boolean {
  const u = maybeUser();
  if (!u) return true;
  const s = viewScope();
  return s === "all" || ownerId === (s === "me" ? u.id : s);
}
