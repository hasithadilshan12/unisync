import { workloadSettingsSchema } from "@/lib/admin-schemas";
import {
  getWorkloadSettings,
  updateWorkloadSettings,
} from "@/server/admin/service";
import { requireUser } from "@/server/auth/guards";
import {
  ApiError,
  assertSameOrigin,
  handleApi,
} from "@/server/http";
import { textParam } from "@/server/route-helpers";

export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return getWorkloadSettings(user, textParam(sp, "termId"));
  });
}

export async function PUT(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Request body must be a JSON object.");
    }
    const bodyTermId =
      typeof (raw as Record<string, unknown>).termId === "string"
        ? ((raw as Record<string, unknown>).termId as string)
        : null;
    const input = workloadSettingsSchema.parse(raw);
    return updateWorkloadSettings(
      user,
      textParam(sp, "termId") ?? bodyTermId,
      input,
    );
  });
}
