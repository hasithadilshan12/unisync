import { suggestDeadlineDatesSchema } from "@/lib/activity-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { suggestDeadlineDates } from "@/server/scheduling/service";

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await parseJson(request, suggestDeadlineDatesSchema);
    return suggestDeadlineDates(user, input);
  });
}
