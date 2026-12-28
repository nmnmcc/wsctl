CREATE TABLE "givings" (
	"activity_id" uuid PRIMARY KEY,
	"admin_id" uuid NOT NULL,
	"note_id" uuid
);
--> statement-breakpoint
CREATE INDEX "givings_admin_id_activity_id_index" ON "givings" ("admin_id","activity_id");--> statement-breakpoint
CREATE INDEX "givings_note_id_index" ON "givings" ("note_id");--> statement-breakpoint
ALTER TABLE "givings" ADD CONSTRAINT "givings_activity_id_activities_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "givings" ADD CONSTRAINT "givings_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "givings" ADD CONSTRAINT "givings_note_id_ticket_replies_id_fkey" FOREIGN KEY ("note_id") REFERENCES "ticket_replies"("id") ON DELETE SET NULL;