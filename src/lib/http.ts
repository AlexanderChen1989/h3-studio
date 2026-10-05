import { ZodError, type ZodType } from "zod";
import { ComfyError } from "./comfy/client";

export class UserError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const json = (data: unknown, status = 200): Response => Response.json(data, { status });

export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response> | Response) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof UserError) return json({ error: e.message }, e.status);
      if (e instanceof ZodError) return json({ error: e.issues[0]?.message ?? "参数错误" }, 400);
      if (e instanceof ComfyError) return json({ error: e.message }, 503);
      console.error(e);
      return json({ error: (e as Error).message || "服务器错误" }, 500);
    }
  };
}

export async function readJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  return schema.parse(await req.json().catch(() => ({})));
}
