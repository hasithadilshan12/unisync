import { suggestSlotsSchema } from "@/lib/activity-schemas";
import { requireUser } from "@/server/auth/guards";
import { ApiError, assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { suggestSessionSlots } from "@/server/scheduling/service";

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await parseJson(request, suggestSlotsSchema);
    try {
      return await suggestSessionSlots(user, input);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw error;
    }
  });
}
