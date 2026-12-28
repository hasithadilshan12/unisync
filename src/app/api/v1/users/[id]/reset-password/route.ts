import { resetUserPassword } from "@/server/users/service";
import { resetPasswordSchema } from "@/lib/admin-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, ApiError, handleApi } from "@/server/http";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    // Body is optional (admin may omit it to auto-generate a temporary password).
    let input: { newPassword?: string } = {};
    const text = await request.text();
    if (text.trim()) {
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
      }
      input = resetPasswordSchema.parse(raw);
    }
    return resetUserPassword(user, id, input);
  });
}
