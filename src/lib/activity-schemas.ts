import { z } from "zod";
import {
  ACTIVITY_TYPES,
  SESSION_TYPES,
} from "@/lib/constants";

/** Optional nullable trimmed text; "" becomes null, undefined stays undefined. */
export const nullishText = (max: number, label = "Text") =>
  z
    .union([
      z.string().trim().max(max, `${label} must be at most ${max} characters.`),
      z.null(),
    ])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v));

export const isoInstant = z.iso.datetime({ offset: true, message: "Enter a valid date and time." }).transform((v) => new Date(v));

export const activityTypeSchema = z.enum(ACTIVITY_TYPES);
export const sessionTypeSchema = z.enum(SESSION_TYPES);

export const createActivitySchema = z.object({
  offeringId: z.uuid("Select an offering."),
  type: activityTypeSchema,
  title: z.string().trim().min(1, "Title is required.").max(200, "Title must be at most 200 characters."),
  description: nullishText(2000, "Description"),
  location: nullishText(200, "Location"),
  lecturerId: z.uuid().nullable().optional(),
  startAt: isoInstant.optional(),
  endAt: isoInstant.optional(),
  dueAt: isoInstant.optional(),
  estimatedHours: z
    .number()
    .positive("Estimated hours must be greater than 0.")
    .max(200, "Estimated hours must be at most 200.")
    .nullable()
    .optional(),
});

export type CreateActivityInput = z.infer<typeof createActivitySchema>;

export const updateActivitySchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(200).optional(),
  description: nullishText(2000, "Description"),
  location: nullishText(200, "Location"),
  lecturerId: z.uuid().nullable().optional(),
  startAt: isoInstant.optional(),
  endAt: isoInstant.optional(),
  dueAt: isoInstant.optional(),
  estimatedHours: z
    .number()
    .positive("Estimated hours must be greater than 0.")
    .max(200, "Estimated hours must be at most 200.")
    .optional(),
  version: z.number().int().nonnegative(),
});

export type UpdateActivityInput = z.infer<typeof updateActivitySchema>;

export const createSeriesSchema = z.object({
  type: sessionTypeSchema,
  title: z.string().trim().min(1, "Title is required.").max(200),
  description: nullishText(2000, "Description"),
  location: nullishText(200, "Location"),
  startTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a start time as HH:MM."),
  durationMinutes: z
    .number()
    .int("Duration must be a whole number of minutes.")
    .min(15, "Duration must be at least 15 minutes.")
    .max(1440, "Duration must be at most 24 hours."),
  daysOfWeek: z
    .array(z.number().int().min(1).max(7))
    .min(1, "Select at least one weekday.")
    .max(7),
  startDate: z.iso.date("Enter a valid start date."),
  endDate: z.iso.date("Enter a valid end date."),
  lecturerId: z.uuid().nullable().optional(),
});

export type CreateSeriesInput = z.infer<typeof createSeriesSchema>;

export const publishSchema = z.object({
  overrideReason: z
    .union([
      z.string().trim().min(3, "Override reason must be at least 3 characters.").max(1000),
      z.null(),
    ])
    .optional(),
  confirmPast: z.boolean().optional(),
});

export type PublishInput = z.infer<typeof publishSchema>;

export const rescheduleSchema = z.object({
  startAt: isoInstant.optional(),
  endAt: isoInstant.optional(),
  dueAt: isoInstant.optional(),
  lecturerId: z.uuid().nullable().optional(),
  location: nullishText(200, "Location"),
  reason: z.string().trim().min(3, "A reason is required (at least 3 characters).").max(500),
  overrideReason: z
    .union([
      z.string().trim().min(3, "Override reason must be at least 3 characters.").max(1000),
      z.null(),
    ])
    .optional(),
  version: z.number().int().nonnegative().optional(),
});

export type RescheduleInput = z.infer<typeof rescheduleSchema>;

export const cancelSchema = z.object({
  reason: z.string().trim().min(3, "A reason is required (at least 3 characters).").max(500),
});

export const cancelSeriesSchema = z.object({
  fromDate: z.iso.date("Enter a valid date."),
  reason: z.string().trim().min(3, "A reason is required (at least 3 characters).").max(500),
});

export const conflictCheckSchema = z.object({
  offeringId: z.uuid("Select an offering."),
  type: activityTypeSchema,
  startAt: isoInstant,
  endAt: isoInstant,
  lecturerId: z.uuid().nullable().optional(),
  excludeActivityId: z.uuid().nullable().optional(),
});

export const suggestSlotsSchema = z.object({
  offeringId: z.uuid("Select an offering."),
  type: sessionTypeSchema,
  durationMinutes: z.number().int().min(15).max(1440).optional(),
  preferredStart: isoInstant.optional(),
  rangeDays: z.number().int().min(1).max(30).optional(),
  lecturerId: z.uuid().nullable().optional(),
});

export const suggestDeadlineDatesSchema = z.object({
  offeringId: z.uuid("Select an offering."),
  estimatedHours: z.number().positive().max(200).optional(),
  preferredDueAt: isoInstant.optional(),
  rangeDays: z.number().int().min(1).max(30).optional(),
  excludeActivityId: z.uuid().nullable().optional(),
});

export const createReportSchema = z.object({
  activityAId: z.uuid("Select the first session."),
  activityBId: z.uuid("Select the second session."),
  description: z
    .string()
    .trim()
    .min(5, "Please describe the problem in at least 5 characters.")
    .max(500, "Description must be at most 500 characters."),
});

export const updateReportStatusSchema = z.object({
  status: z.enum(["UNDER_REVIEW", "RESOLVED", "DISMISSED"]),
  resolutionNote: nullishText(500, "Resolution note"),
});
