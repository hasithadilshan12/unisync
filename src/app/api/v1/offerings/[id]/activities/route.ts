import {
  listOfferingActivities,
  type OfferingActivityFilters,
} from "@/server/activities/service";
import { requireUser } from "@/server/auth/guards";
import { ApiError, handleApi } from "@/server/http";
import { intParam, textParam } from "@/server/route-helpers";
import { addDays, isValidDateString, startOfColomboDay } from "@/lib/time";

function parseDateBoundary(raw: string | null, bound: "from" | "to"): Date | null {
  if (!raw) return null;
  if (isValidDateString(raw)) {
    return bound === "from" ? startOfColomboDay(raw) : startOfColomboDay(addDays(raw, 1));
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw new ApiError(400, "INVALID_RANGE", `Enter a valid '${bound}' date or timestamp.`);
  }
  return d;
}

export async function GET(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    const sp = new URL(request.url).searchParams;
    const filters: OfferingActivityFilters = {
      status: textParam(sp, "status"),
      includeCancelled: sp.get("includeCancelled") === "true",
      type: textParam(sp, "type"),
      from: parseDateBoundary(textParam(sp, "from"), "from"),
      to: parseDateBoundary(textParam(sp, "to"), "to"),
      q: textParam(sp, "q"),
      seriesId: textParam(sp, "seriesId"),
      page: intParam(sp, "page", { min: 1 }),
      pageSize: intParam(sp, "pageSize", { min: 1, max: 100 }),
    };
    return listOfferingActivities(user, id, filters);
  });
}
