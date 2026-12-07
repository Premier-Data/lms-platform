// Small fetch helper for the shims. Errors carry the route status and error code.
export class ApiError extends Error {
  status: number;
  code: string | null;
  body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>, fallback: string) {
    const code = typeof body.error === "string" ? body.error : null;
    super(code ?? fallback);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export class NotSupportedInLms extends Error {
  constructor(what = "This action") {
    super(`${what} is not available in the LMS`);
    this.name = "NotSupportedInLms";
  }
}

export async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, body, `Request failed (${res.status})`);
  return body as T;
}

export function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}
