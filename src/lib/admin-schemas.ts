import { z } from "zod";

export const STAFF_ROLES = ["LECTURER", "COORDINATOR"] as const;

export const programmeCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Code must be at least 2 characters.")
    .max(20, "Code must be at most 20 characters.")
    .regex(/^[A-Z0-9-]+$/, "Use letters, numbers and hyphens only."),
  name: z.string().trim().min(2, "Name is required.").max(150),
});

export const programmeUpdateSchema = z.object({
  code: programmeCreateSchema.shape.code.optional(),
  name: z.string().trim().min(2).max(150).optional(),
  isActive: z.boolean().optional(),
});

export const termCreateSchema = z.object({
  name: z.string().trim().min(2, "Name is required.").max(100),
  startDate: z.iso.date("Enter a valid start date."),
  endDate: z.iso.date("Enter a valid end date."),
});

export const termUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  startDate: z.iso.date().optional(),
  endDate: z.iso.date().optional(),
});

export const courseCreateSchema = z.object({
  programmeId: z.uuid("Select a programme."),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Code must be at least 2 characters.")
    .max(20)
    .regex(/^[A-Z0-9-]+$/, "Use letters, numbers and hyphens only."),
  title: z.string().trim().min(2, "Title is required.").max(200),
  credits: z.number().int().min(0).max(60).optional().default(3),
});

export const courseUpdateSchema = z.object({
  programmeId: z.uuid().optional(),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(20)
    .regex(/^[A-Z0-9-]+$/, "Use letters, numbers and hyphens only.")
    .optional(),
  title: z.string().trim().min(2).max(200).optional(),
  credits: z.number().int().min(0).max(60).optional(),
  isActive: z.boolean().optional(),
});

export const offeringCreateSchema = z.object({
  courseId: z.uuid("Select a course."),
  termId: z.uuid("Select a term.").optional(),
  section: z.string().trim().min(1).max(40).optional().default("Main"),
  lecturerIds: z.array(z.uuid()).max(20).optional().default([]),
});

export const offeringUpdateSchema = z.object({
  section: z.string().trim().min(1).max(40).optional(),
});

export const assignLecturerSchema = z.object({
  lecturerId: z.uuid("Select a lecturer."),
});

export const enrolmentsSchema = z
  .object({
    studentId: z.uuid().optional(),
    studentIds: z.array(z.uuid()).max(500).optional(),
  })
  .refine((v) => v.studentId || (v.studentIds && v.studentIds.length > 0), {
    message: "Select at least one student.",
    path: ["studentIds"],
  });

export const assignCoordinatorSchema = z.object({
  userId: z.uuid("Select a coordinator."),
});

const registrationNoSchema = z
  .string()
  .trim()
  .min(1, "Registration number is required.")
  .max(40, "Registration number is too long.");

const nonStudentRoleSchema = z.enum(["LECTURER", "COORDINATOR", "ADMIN"]);

export const userCreateSchema = z.object({
  email: z.email("Enter a valid email address.").max(254).transform((v) => v.trim().toLowerCase()),
  fullName: z.string().trim().min(2, "Full name is required.").max(150),
  role: z.enum(["STUDENT", "LECTURER", "COORDINATOR", "ADMIN"]),
  registrationNo: z.string().trim().max(40).optional().nullable(),
  programmeId: z.uuid().optional().nullable(),
  contactNo: z.string().trim().max(30).optional().nullable(),
  password: z.string().max(100).optional(),
});

export const userUpdateSchema = z.object({
  email: z.email("Enter a valid email address.").max(254).transform((v) => v.trim().toLowerCase()).optional(),
  fullName: z.string().trim().min(2).max(150).optional(),
  role: z.enum(["STUDENT", "LECTURER", "COORDINATOR", "ADMIN"]).optional(),
  registrationNo: z.string().trim().max(40).nullable().optional(),
  programmeId: z.uuid().nullable().optional(),
  contactNo: z.string().trim().max(30).nullable().optional(),
});

export const resetPasswordSchema = z.object({
  newPassword: z.string().max(100).optional(),
});

export const workloadSettingsSchema = z
  .object({
    windowDays: z.number().int().min(1, "Window must be at least 1 day.").max(60, "Window must be at most 60 days."),
    mediumDeadlineCount: z.number().int().min(1, "Medium deadline count must be at least 1.").max(50),
    highDeadlineCount: z.number().int().min(1, "High deadline count must be at least 1.").max(50),
    mediumEffortHours: z.number().min(0.5, "Medium effort must be at least 0.5 h.").max(500),
    highEffortHours: z.number().min(0.5, "High effort must be at least 0.5 h.").max(500),
    defaultHoursAssignment: z.number().min(0.5, "Default assignment hours must be at least 0.5.").max(200),
    defaultHoursOtherDeadline: z.number().min(0.5, "Default deadline hours must be at least 0.5.").max(200),
    suggestRangeDays: z.number().int().min(1, "Range must be at least 1 day.").max(30, "Range must be at most 30 days."),
    dayStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM."),
    dayEndTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM."),
    allowedWeekdays: z
      .array(z.number().int().min(1).max(7))
      .min(1, "Select at least one working day."),
  })
  .superRefine((value, ctx) => {
    if (value.highDeadlineCount < value.mediumDeadlineCount) {
      ctx.addIssue({
        code: "custom",
        path: ["highDeadlineCount"],
        message: "High threshold must be greater than or equal to Medium threshold.",
      });
    }
    if (value.highEffortHours < value.mediumEffortHours) {
      ctx.addIssue({
        code: "custom",
        path: ["highEffortHours"],
        message: "High effort threshold must be greater than or equal to Medium threshold.",
      });
    }
    if (value.dayEndTime <= value.dayStartTime) {
      ctx.addIssue({
        code: "custom",
        path: ["dayEndTime"],
        message: "Day end time must be after day start time.",
      });
    }
    const unique = new Set(value.allowedWeekdays);
    if (unique.size !== value.allowedWeekdays.length) {
      ctx.addIssue({
        code: "custom",
        path: ["allowedWeekdays"],
        message: "Weekdays must not repeat.",
      });
    }
  });

export const generateTempPasswordSchema = z.object({
  password: z.string().min(8).max(100),
});

export { registrationNoSchema, nonStudentRoleSchema };
