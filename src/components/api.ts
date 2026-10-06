async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `请求失败（${res.status}）`);
  return data as T;
}

export const api = {
  get: <T = unknown>(p: string) => send<T>("GET", p),
  post: <T = unknown>(p: string, b?: unknown) => send<T>("POST", p, b ?? {}),
  patch: <T = unknown>(p: string, b: unknown) => send<T>("PATCH", p, b),
  put: <T = unknown>(p: string, b: unknown) => send<T>("PUT", p, b),
  del: <T = unknown>(p: string) => send<T>("DELETE", p),
  async upload(file: File): Promise<{ uploadId: string; filename: string; kind: string }> {
    const res = await fetch(`/api/uploads?filename=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "上传失败");
    return data;
  },
};
