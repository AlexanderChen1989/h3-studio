import { currentToken } from "@/lib/auth/context";
import { clearSession, json, route } from "@/lib/http";
import * as repo from "@/lib/repo";

export const POST = route(async () => {
  const token = currentToken();
  if (token) repo.deleteSession(token);
  return clearSession(json({ ok: true }));
}, { allowPasswordChange: true });
