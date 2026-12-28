import { importEnrolments, readCsvUpload } from "@/server/imports/service";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi } from "@/server/http";

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const text = await readCsvUpload(request);
    return importEnrolments(user, text);
  });
}
