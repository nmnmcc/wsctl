CREATE TABLE "setting_plans" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"publish_at" timestamptz NOT NULL,
	"note" text NOT NULL,
	"admin_id" uuid,
	"is_ordered" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "setting_drafts" ADD COLUMN "plan_id" uuid;--> statement-breakpoint
CREATE INDEX "setting_drafts_plan_id_index" ON "setting_drafts" ("plan_id");--> statement-breakpoint
CREATE INDEX "setting_plans_admin_id_index" ON "setting_plans" ("admin_id");--> statement-breakpoint
ALTER TABLE "setting_drafts" ADD CONSTRAINT "setting_drafts_plan_id_setting_plans_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "setting_plans"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "setting_plans" ADD CONSTRAINT "setting_plans_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "setting_plans"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
