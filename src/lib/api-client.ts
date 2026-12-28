"use client";

export type FieldErrors = Record<string, string[]>;

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fieldErrors?: FieldErrors,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiClientError";
  }

  /** First message for a field, when present. */
  field(name: string): string | undefined {
    return this.fieldErrors?.[name]?.[0];
  }
}

type ApiOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
  /** Set false to suppress automatic redirect on 401/forced password change. */
  handleAuth?: boolean;
};

function redirectToLogin() {
  if (typeof window === "undefined") return;
  if (window.location.pathname === "/login") return;
  const next = window.location.pathname + window.location.search;
  // Full navigation intentionally resets all client state after the session ends.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = `/login?expired=1&next=${encodeURIComponent(next)}`;
}

/**
 * Typed fetch wrapper for /api/v1. Sends the session cookie, JSON bodies,
 * turns error responses into ApiClientError and handles expired sessions.
 */
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method = "GET", body, formData, signal, handleAuth = true } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  let payload: BodyInit | undefined;
  if (formData) {
    payload = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: payload,
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiClientError(0, "NETWORK_ERROR", "Could not reach the server. Check your connection and try again.");
  }

  if (response.status === 204) return undefined as T;

  const contentType = response.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  const data: unknown = isJson ? await response.json().catch(() => null) : await response.text().catch(() => "");

  if (!response.ok) {
    const err = (isJson && data && typeof data === "object" && "error" in data
      ? (data as { error: { code?: string; message?: string; fieldErrors?: FieldErrors; details?: unknown } }).error
      : null) ?? {};
    const apiError = new ApiClientError(
      response.status,
      err.code ?? "REQUEST_FAILED",
      err.message ?? "Something went wrong. Please try again.",
      err.fieldErrors,
      err.details,
    );
    if (handleAuth) {
      if (apiError.code === "PASSWORD_CHANGE_REQUIRED") {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = "/change-password";
      } else if (response.status === 401 && !path.startsWith("/auth/")) {
        redirectToLogin();
      }
    }
    throw apiError;
  }

  return data as T;
}

/** Builds a query string from params, omitting null/undefined/empty values. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    sp.set(key, String(value));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}
