import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { writeAudit } from "@/server/audit";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { updateProfileSchema } from "@/lib/validation";

export async function PATCH(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { fullName, contactNo } = await parseJson(request, updateProfileSchema);

    const [updated] = await db
      .update(users)
      .set({
        fullName,
        contactNo: contactNo ? contactNo : null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        registrationNo: users.registrationNo,
        programmeId: users.programmeId,
        contactNo: users.contactNo,
        mustChangePassword: users.mustChangePassword,
      });

    await writeAudit({
      userId: user.id,
      action: "PROFILE_UPDATED",
      entityType: "user",
      entityId: user.id,
    });

    return { user: updated };
  });
}
