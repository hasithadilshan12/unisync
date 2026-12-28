import { ZodError, type ZodType } from "zod";

export type FieldErrors = Record<string, string[]>;

/** Error type thrown by API/service code; mapped to a consistent JSON error body. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fieldErrors?: FieldErrors,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function fieldErrorsFromZod(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.map(String).join(".") : "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  fieldErrors?: FieldErrors,
  details?: unknown,
): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        ...(fieldErrors ? { fieldErrors } : {}),
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status },
  );
}

/**
 * Wraps a route handler body: converts thrown ApiError/ZodError into the
 * standard error contract and hides unexpected errors behind a 500.
 */
export async function handleApi(fn: () => Promise<unknown>): Promise<Response> {
  try {
    const result = await fn();
    if (result instanceof Response) return result;
    return Response.json(result ?? { ok: true });
  } catch (error) {
    if (error instanceof ApiError) {
      return jsonError(
        error.status,
        error.code,
        error.message,
        error.fieldErrors,
        error.details,
      );
    }
    if (error instanceof ZodError) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        "Please check the highlighted fields.",
        fieldErrorsFromZod(error),
      );
    }
    console.error("[api] Unhandled error:", error);
    return jsonError(500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
  }
}

export async function parseJson<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  return schema.parse(raw);
}

/**
 * CSRF defence for cookie-authenticated mutations: browsers always attach
 * Origin (or Sec-Fetch-Site) to cross-site requests. Reject anything whose
 * origin does not match this deployment.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (origin) {
    const expected = new URL(request.url).origin;
    if (origin !== expected) {
      throw new ApiError(403, "CSRF_BLOCKED", "Request origin is not allowed.");
    }
    return;
  }
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new ApiError(403, "CSRF_BLOCKED", "Request origin is not allowed.");
  }
}

export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim().slice(0, 45) || null;
  return request.headers.get("x-real-ip")?.slice(0, 45) ?? null;
}
