import type { ZodType } from "zod";
import { ApiError } from "@/server/http";

/** Parses an optional integer query parameter, throwing 400 when invalid. */
export function intParam(
  sp: URLSearchParams,
  key: string,
  options: { min?: number; max?: number } = {},
): number | undefined {
  const raw = sp.get(key);
  if (raw === null || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    throw new ApiError(400, "INVALID_QUERY", `Query parameter "${key}" must be a whole number.`);
  }
  if (options.min !== undefined && value < options.min) {
    throw new ApiError(400, "INVALID_QUERY", `Query parameter "${key}" must be at least ${options.min}.`);
  }
  if (options.max !== undefined && value > options.max) {
    throw new ApiError(400, "INVALID_QUERY", `Query parameter "${key}" must be at most ${options.max}.`);
  }
  return value;
}

export function textParam(sp: URLSearchParams, key: string): string | null {
  const raw = sp.get(key);
  if (raw === null) return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

/** Parses a JSON body when present, otherwise returns `fallback`. */
export async function parseOptionalJson<T>(
  request: Request,
  schema: ZodType<T>,
  fallback: T,
): Promise<T> {
  const text = await request.text();
  if (!text.trim()) return fallback;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  return schema.parse(raw);
}

/** Reads an identifier from the query string, or optionally from a JSON body. */
export async function idFromQueryOrBody(
  request: Request,
  sp: URLSearchParams,
  key: string,
  options: { fromBody?: boolean; bodyKey?: string } = {},
): Promise<string> {
  const fromQuery = sp.get(key)?.trim();
  if (fromQuery) return fromQuery;
  if (options.fromBody !== false) {
    try {
      const body = (await request.json()) as Record<string, unknown> | null;
      const value = body?.[options.bodyKey ?? key];
      if (typeof value === "string" && value.trim()) return value.trim();
    } catch {
      // no JSON body provided
    }
  }
  throw new ApiError(400, "MISSING_ID", `"${key}" is required.`);
}

export function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
