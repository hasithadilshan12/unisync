import { getCalendar } from "@/server/calendar/service";
import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";
import { textParam } from "@/server/route-helpers";

export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return getCalendar(user, {
      termId: textParam(sp, "termId"),
      from: textParam(sp, "from"),
      to: textParam(sp, "to"),
      view: textParam(sp, "view"),
      types: textParam(sp, "types"),
      status: textParam(sp, "status"),
      includeCancelled: sp.get("includeCancelled") === "true",
      offeringId: textParam(sp, "offeringId"),
      programmeId: textParam(sp, "programmeId"),
      lecturerId: textParam(sp, "lecturerId"),
      q: textParam(sp, "q"),
    });
  });
}
