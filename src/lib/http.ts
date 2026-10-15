import { ZodError, type ZodType } from "zod";
import { ComfyError } from "./comfy/client";
import { dlog } from "./log";

export class UserError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const json = (data: unknown, status = 200): Response => Response.json(data, { status });

export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response> | Response) {
  return async (...args: A): Promise<Response> => {
    const fail = (message: string, status: number): Response => {
      const req = args[0] instanceof Request ? args[0] : null;
      dlog("api", `${req ? `${req.method} ${new URL(req.url).pathname}` : "?"} → ${status} ${message}`);
      return json({ error: message }, status);
    };
    try {
      return await fn(...args);
    } catch (e) {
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
