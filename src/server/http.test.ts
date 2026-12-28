import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  ApiError,
  assertSameOrigin,
  fieldErrorsFromZod,
  handleApi,
  jsonError,
  parseJson,
} from "@/server/http";

function request(body: string, headers: Record<string, string> = {}) {
  return new Request("https://unisync.test/api/v1/activities", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

describe("handleApi error contract", () => {
  it("wraps plain results in JSON and passes Response objects through", async () => {
    const json = await handleApi(async () => ({ ok: true }));
    expect(json.status).toBe(200);
    expect(await json.json()).toEqual({ ok: true });

    const response = await handleApi(async () => new Response("raw", { status: 201 }));
    expect(response.status).toBe(201);
  });

  it("maps ApiError fields, status and details", async () => {
    const res = await handleApi(async () => {
      throw new ApiError(422, "OVERRIDE_REQUIRED", "Override required", {
        overrideReason: ["Reason is required"],
      }, { activeConflicts: 2 });
    });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: {
        code: "OVERRIDE_REQUIRED",
        message: "Override required",
        fieldErrors: { overrideReason: ["Reason is required"] },
        details: { activeConflicts: 2 },
      },
    });
  });

  it("maps ZodError to 400 VALIDATION_ERROR with dotted field paths", async () => {
    const schema = z.object({
      email: z.email("Enter a valid email address."),
      slots: z.array(z.object({ startAt: z.string().min(1, "Start is required.") })),
    });
    const res = await handleApi(async () => {
      schema.parse({ email: "bad", slots: [{ startAt: "" }] });
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: { code: string; message: string; fieldErrors: Record<string, string[]> };
    };
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.fieldErrors.email).toEqual(["Enter a valid email address."]);
    expect(body.error.fieldErrors["slots.0.startAt"]).toEqual(["Start is required."]);
  });

  it("hides unexpected error details behind a 500", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handleApi(async () => {
      throw new Error("database password leaked in message");
    });
    spy.mockRestore();
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("password leaked");
    expect(JSON.parse(text)).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." },
    });
  });

  it("builds JSON error responses directly", async () => {
    const res = jsonError(404, "NOT_FOUND", "Not found");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "NOT_FOUND", message: "Not found" } });
  });

  it("groups Zod issues by path", () => {
    const result = z.object({ a: z.string().min(1), b: z.string().min(1) }).safeParse({ a: "", b: "" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error)).toEqual({ a: ["Too small: expected string to have >=1 characters"], b: ["Too small: expected string to have >=1 characters"] });
    }
  });
});

describe("parseJson", () => {
  it("parses and validates a JSON body", async () => {
    const schema = z.object({ name: z.string().trim().min(1) });
    await expect(parseJson(request('{"name":"  Amal  "}'), schema)).resolves.toEqual({
      name: "Amal",
    });
  });

  it("rejects malformed JSON with INVALID_JSON", async () => {
    const schema = z.object({ name: z.string() });
    await expect(parseJson(request("{not json"), schema)).rejects.toMatchObject({
      status: 400,
      code: "INVALID_JSON",
    });
  });

  it("throws a ZodError for schema mismatches", async () => {
    const schema = z.object({ name: z.string().min(1) });
    await expect(parseJson(request('{"name":""}'), schema)).rejects.toBeInstanceOf(z.ZodError);
  });
});

describe("assertSameOrigin (CSRF defence)", () => {
  it("allows same-origin browser mutations", () => {
    expect(() =>
      assertSameOrigin(request("{}", { origin: "https://unisync.test" })),
    ).not.toThrow();
  });

  it("rejects a mismatched Origin with 403 CSRF_BLOCKED", () => {
    expect(() =>
      assertSameOrigin(request("{}", { origin: "https://evil.example" })),
    ).toThrowError(ApiError);
    try {
      assertSameOrigin(request("{}", { origin: "https://evil.example" }));
    } catch (error) {
      expect(error).toMatchObject({ status: 403, code: "CSRF_BLOCKED" });
    }
  });

  it("falls back to Sec-Fetch-Site when Origin is absent", () => {
    expect(() => assertSameOrigin(request("{}", { "sec-fetch-site": "same-origin" }))).not.toThrow();
    expect(() => assertSameOrigin(request("{}", { "sec-fetch-site": "none" }))).not.toThrow();
    expect(() => assertSameOrigin(request("{}"))).not.toThrow();
    expect(() => assertSameOrigin(request("{}", { "sec-fetch-site": "cross-site" }))).toThrowError(
      /origin is not allowed/i,
    );
  });
});
