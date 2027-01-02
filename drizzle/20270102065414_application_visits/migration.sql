CREATE TABLE "application_visits" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"application_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid,
	"ran_out_at" timestamptz,
	CONSTRAINT "application_visits_application_id_session_id_unique" UNIQUE("application_id","session_id"),
	CONSTRAINT "application_visits_end" CHECK ("session_id" is null or "ran_out_at" is null)
);
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "notice_address" text;--> statement-breakpoint
ALTER TABLE "authorizations" ADD COLUMN "visit_id" uuid;--> statement-breakpoint
CREATE INDEX "application_visits_session_id_index" ON "application_visits" ("session_id");--> statement-breakpoint
CREATE INDEX "application_visits_user_id_index" ON "application_visits" ("user_id");--> statement-breakpoint
CREATE INDEX "application_visits_over" ON "application_visits" ("application_id") WHERE "session_id" is null and "ran_out_at" is null;--> statement-breakpoint
CREATE INDEX "authorizations_visit_id_index" ON "authorizations" ("visit_id");--> statement-breakpoint
ALTER TABLE "application_visits" ADD CONSTRAINT "application_visits_application_id_applications_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "application_visits" ADD CONSTRAINT "application_visits_session_id_sessions_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "authorizations" ADD CONSTRAINT "authorizations_visit_id_application_visits_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "application_visits"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "application_visits" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
