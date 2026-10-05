import fs from "node:fs";
import { POST as upload } from "@/app/api/uploads/route";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (req: Request, ctx: any) => Promise<Response>;
export async function call(handler: Handler, o: { method?: string; body?: unknown; params?: Record<string, string>; url?: string } = {}) {
  const req = new Request(o.url ?? "http://x/api", { method: o.method ?? "POST", headers: { "content-type": "application/json" }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const res = await handler(req, { params: Promise.resolve(o.params ?? {}) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
export async function uploadFixture(abs: string, filename: string): Promise<{ uploadId: string; filename: string }> {
  const res = await upload(new Request(`http://x/api/uploads?filename=${encodeURIComponent(filename)}`, { method: "POST", body: fs.readFileSync(abs), duplex: "half" } as RequestInit));
  return res.json();
}
