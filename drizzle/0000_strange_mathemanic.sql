CREATE TYPE "public"."activity_status" AS ENUM('DRAFT', 'PUBLISHED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."activity_type" AS ENUM('LECTURE', 'TUTORIAL', 'LAB', 'PRESENTATION', 'EXAM', 'QUIZ', 'OTHER_SESSION', 'ASSIGNMENT', 'OTHER_DEADLINE');--> statement-breakpoint
CREATE TYPE "public"."history_action" AS ENUM('CREATED', 'UPDATED', 'PUBLISHED', 'RESCHEDULED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."override_kind" AS ENUM('CONFLICT', 'WORKLOAD');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED');--> statement-breakpoint
CREATE TYPE "public"."scheduling_kind" AS ENUM('SESSION', 'DEADLINE');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('STUDENT', 'LECTURER', 'COORDINATOR', 'ADMIN');--> statement-breakpoint
CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offering_id" uuid NOT NULL,
	"series_id" uuid,
	"type" "activity_type" NOT NULL,
	"scheduling_kind" "scheduling_kind" NOT NULL,
	"title" varchar(200) NOT NULL,
	"description" text,
	"location" varchar(200),
	"start_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"due_at" timestamp with time zone,
	"estimated_hours" double precision,
	"lecturer_id" uuid,
	"status" "activity_status" DEFAULT 'DRAFT' NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid,
	"published_at" timestamp with time zone,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activities_session_times_check" CHECK ("activities"."scheduling_kind" <> 'SESSION' OR ("activities"."start_at" IS NOT NULL AND "activities"."end_at" IS NOT NULL AND "activities"."end_at" > "activities"."start_at")),
	CONSTRAINT "activities_deadline_fields_check" CHECK ("activities"."scheduling_kind" <> 'DEADLINE' OR ("activities"."due_at" IS NOT NULL AND "activities"."estimated_hours" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "activity_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"action" "history_action" NOT NULL,
	"old_start_at" timestamp with time zone,
	"old_end_at" timestamp with time zone,
	"old_due_at" timestamp with time zone,
	"new_start_at" timestamp with time zone,
	"new_end_at" timestamp with time zone,
	"new_due_at" timestamp with time zone,
	"old_status" "activity_status",
	"new_status" "activity_status",
	"old_location" varchar(200),
	"new_location" varchar(200),
	"reason" text,
	"override_id" uuid,
	"changed_by" uuid NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "activity_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offering_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"type" "activity_type" NOT NULL,
	"title" varchar(200) NOT NULL,
	"description" text,
	"location" varchar(200),
	"start_time" time NOT NULL,
	"duration_minutes" integer NOT NULL,
	"days_of_week" integer[] NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"lecturer_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_series_duration_check" CHECK ("activity_series"."duration_minutes" > 0),
	CONSTRAINT "activity_series_date_range_check" CHECK ("activity_series"."end_date" >= "activity_series"."start_date")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"action" varchar(80) NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" varchar(64),
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conflict_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"conflicting_activity_id" uuid,
	"kind" "override_kind" NOT NULL,
	"reason" text NOT NULL,
	"overridden_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conflict_report_confirmations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conflict_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pair_low_activity_id" uuid NOT NULL,
	"pair_high_activity_id" uuid NOT NULL,
	"reporter_id" uuid NOT NULL,
	"description" text NOT NULL,
	"status" "report_status" DEFAULT 'OPEN' NOT NULL,
	"resolution_note" text,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conflict_reports_pair_order_check" CHECK ("conflict_reports"."pair_low_activity_id" < "conflict_reports"."pair_high_activity_id")
);
--> statement-breakpoint
CREATE TABLE "course_offerings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"term_id" uuid NOT NULL,
	"section" varchar(40) DEFAULT 'Main' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"programme_id" uuid NOT NULL,
	"code" varchar(20) NOT NULL,
	"title" varchar(200) NOT NULL,
	"credits" integer DEFAULT 3 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "enrollments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offering_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" varchar(50) NOT NULL,
	"title" varchar(200) NOT NULL,
	"message" text NOT NULL,
	"link" varchar(300),
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "offering_lecturers" (
	"offering_id" uuid NOT NULL,
	"lecturer_id" uuid NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offering_lecturers_offering_id_lecturer_id_pk" PRIMARY KEY("offering_id","lecturer_id")
);
--> statement-breakpoint
CREATE TABLE "programme_coordinators" (
	"programme_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "programme_coordinators_programme_id_user_id_pk" PRIMARY KEY("programme_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "programmes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(20) NOT NULL,
	"name" varchar(150) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"remind_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"ip_address" varchar(45),
	"user_agent" varchar(300),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "terms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "terms_date_range_check" CHECK ("terms"."end_date" > "terms"."start_date")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" varchar(150) NOT NULL,
	"role" "user_role" NOT NULL,
	"registration_no" varchar(40),
	"programme_id" uuid,
	"contact_no" varchar(30),
	"is_active" boolean DEFAULT true NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"failed_login_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workload_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"term_id" uuid NOT NULL,
	"window_days" integer DEFAULT 7 NOT NULL,
	"medium_deadline_count" integer DEFAULT 3 NOT NULL,
	"high_deadline_count" integer DEFAULT 4 NOT NULL,
	"medium_effort_hours" double precision DEFAULT 20 NOT NULL,
	"high_effort_hours" double precision DEFAULT 30 NOT NULL,
	"default_hours_assignment" double precision DEFAULT 4 NOT NULL,
	"default_hours_other_deadline" double precision DEFAULT 2 NOT NULL,
	"suggest_range_days" integer DEFAULT 14 NOT NULL,
	"day_start_time" time DEFAULT '08:00:00' NOT NULL,
	"day_end_time" time DEFAULT '18:00:00' NOT NULL,
	"allowed_weekdays" integer[] DEFAULT '{1,2,3,4,5,6}' NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workload_settings_window_check" CHECK ("workload_settings"."window_days" between 1 and 60),
	CONSTRAINT "workload_settings_range_check" CHECK ("workload_settings"."suggest_range_days" between 1 and 30)
);
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_offering_id_course_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."course_offerings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_series_id_activity_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."activity_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_lecturer_id_users_id_fk" FOREIGN KEY ("lecturer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_history" ADD CONSTRAINT "activity_history_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_history" ADD CONSTRAINT "activity_history_override_id_conflict_overrides_id_fk" FOREIGN KEY ("override_id") REFERENCES "public"."conflict_overrides"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_history" ADD CONSTRAINT "activity_history_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_series" ADD CONSTRAINT "activity_series_offering_id_course_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."course_offerings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_series" ADD CONSTRAINT "activity_series_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_series" ADD CONSTRAINT "activity_series_lecturer_id_users_id_fk" FOREIGN KEY ("lecturer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflict_overrides" ADD CONSTRAINT "conflict_overrides_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflict_overrides" ADD CONSTRAINT "conflict_overrides_conflicting_activity_id_activities_id_fk" FOREIGN KEY ("conflicting_activity_id") REFERENCES "public"."activities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflict_overrides" ADD CONSTRAINT "conflict_overrides_overridden_by_users_id_fk" FOREIGN KEY ("overridden_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflict_report_confirmations" ADD CONSTRAINT "conflict_report_confirmations_report_id_conflict_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."conflict_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflict_report_confirmations" ADD CONSTRAINT "conflict_report_confirmations_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflict_reports" ADD CONSTRAINT "conflict_reports_pair_low_activity_id_activities_id_fk" FOREIGN KEY ("pair_low_activity_id") REFERENCES "public"."activities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflict_reports" ADD CONSTRAINT "conflict_reports_pair_high_activity_id_activities_id_fk" FOREIGN KEY ("pair_high_activity_id") REFERENCES "public"."activities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflict_reports" ADD CONSTRAINT "conflict_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflict_reports" ADD CONSTRAINT "conflict_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_offerings" ADD CONSTRAINT "course_offerings_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_offerings" ADD CONSTRAINT "course_offerings_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_programme_id_programmes_id_fk" FOREIGN KEY ("programme_id") REFERENCES "public"."programmes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_offering_id_course_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."course_offerings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offering_lecturers" ADD CONSTRAINT "offering_lecturers_offering_id_course_offerings_id_fk" FOREIGN KEY ("offering_id") REFERENCES "public"."course_offerings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offering_lecturers" ADD CONSTRAINT "offering_lecturers_lecturer_id_users_id_fk" FOREIGN KEY ("lecturer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programme_coordinators" ADD CONSTRAINT "programme_coordinators_programme_id_programmes_id_fk" FOREIGN KEY ("programme_id") REFERENCES "public"."programmes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programme_coordinators" ADD CONSTRAINT "programme_coordinators_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_programme_id_programmes_id_fk" FOREIGN KEY ("programme_id") REFERENCES "public"."programmes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workload_settings" ADD CONSTRAINT "workload_settings_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workload_settings" ADD CONSTRAINT "workload_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activities_offering_status_start_idx" ON "activities" USING btree ("offering_id","status","start_at");--> statement-breakpoint
CREATE INDEX "activities_offering_status_due_idx" ON "activities" USING btree ("offering_id","status","due_at");--> statement-breakpoint
CREATE INDEX "activities_series_idx" ON "activities" USING btree ("series_id");--> statement-breakpoint
CREATE INDEX "activities_lecturer_status_start_idx" ON "activities" USING btree ("lecturer_id","status","start_at");--> statement-breakpoint
CREATE INDEX "activities_status_kind_due_idx" ON "activities" USING btree ("status","scheduling_kind","due_at");--> statement-breakpoint
CREATE INDEX "activity_history_activity_idx" ON "activity_history" USING btree ("activity_id","changed_at");--> statement-breakpoint
CREATE INDEX "activity_series_offering_idx" ON "activity_series" USING btree ("offering_id");--> statement-breakpoint
CREATE INDEX "audit_logs_created_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_user_idx" ON "audit_logs" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "conflict_overrides_activity_idx" ON "conflict_overrides" USING btree ("activity_id");--> statement-breakpoint
CREATE INDEX "conflict_overrides_user_idx" ON "conflict_overrides" USING btree ("overridden_by");--> statement-breakpoint
CREATE UNIQUE INDEX "conflict_report_confirmations_unique" ON "conflict_report_confirmations" USING btree ("report_id","student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conflict_reports_active_pair_unique" ON "conflict_reports" USING btree ("pair_low_activity_id","pair_high_activity_id") WHERE "conflict_reports"."status" in ('OPEN', 'UNDER_REVIEW');--> statement-breakpoint
CREATE INDEX "conflict_reports_status_idx" ON "conflict_reports" USING btree ("status");--> statement-breakpoint
CREATE INDEX "conflict_reports_reporter_idx" ON "conflict_reports" USING btree ("reporter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "course_offerings_course_term_section_unique" ON "course_offerings" USING btree ("course_id","term_id","section");--> statement-breakpoint
CREATE INDEX "course_offerings_term_idx" ON "course_offerings" USING btree ("term_id");--> statement-breakpoint
CREATE UNIQUE INDEX "courses_code_unique" ON "courses" USING btree ("code");--> statement-breakpoint
CREATE INDEX "courses_programme_idx" ON "courses" USING btree ("programme_id");--> statement-breakpoint
CREATE UNIQUE INDEX "enrollments_offering_student_unique" ON "enrollments" USING btree ("offering_id","student_id");--> statement-breakpoint
CREATE INDEX "enrollments_student_idx" ON "enrollments" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "notifications_user_read_created_idx" ON "notifications" USING btree ("user_id","is_read","created_at");--> statement-breakpoint
CREATE INDEX "notifications_user_created_idx" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "offering_lecturers_lecturer_idx" ON "offering_lecturers" USING btree ("lecturer_id");--> statement-breakpoint
CREATE INDEX "programme_coordinators_user_idx" ON "programme_coordinators" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "programmes_code_unique" ON "programmes" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "reminders_activity_user_time_unique" ON "reminders" USING btree ("activity_id","user_id","remind_at");--> statement-breakpoint
CREATE INDEX "reminders_pending_idx" ON "reminders" USING btree ("remind_at") WHERE "reminders"."sent_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_hash_unique" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "terms_name_unique" ON "terms" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "terms_single_active_unique" ON "terms" USING btree ("is_active") WHERE "terms"."is_active" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "users_registration_no_unique" ON "users" USING btree ("registration_no") WHERE "users"."registration_no" is not null;--> statement-breakpoint
CREATE INDEX "users_role_idx" ON "users" USING btree ("role");--> statement-breakpoint
CREATE INDEX "users_programme_idx" ON "users" USING btree ("programme_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workload_settings_term_unique" ON "workload_settings" USING btree ("term_id");