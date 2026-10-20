/** A signed-out (401) or must-change-password (403) answer sends the browser to the sign-in pages; true when it did. */
export function authRedirect(status: number, data: unknown): boolean {
  if (typeof window === "undefined") return false;
  if (status === 401) {
    window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    return true;
  }
  if (status === 403 && (data as { code?: string } | null)?.code === "must_change_password") {
    window.location.replace("/password");
    return true;
  }
  return false;
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    authRedirect(res.status, data);
    throw new Error((data as { error?: string }).error ?? `请求失败（${res.status}）`);
  }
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
    if (!res.ok) {
      authRedirect(res.status, data);
      throw new Error(data.error ?? "上传失败");
    }
    return data;
  },
};
