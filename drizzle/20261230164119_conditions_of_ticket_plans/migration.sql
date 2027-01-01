ALTER TYPE "plan_state" ADD VALUE 'unmet' BEFORE 'failed';--> statement-breakpoint
CREATE TABLE "ticket_plan_readers" (
	"plan_id" uuid,
	"admin_id" uuid,
	CONSTRAINT "ticket_plan_readers_pkey" PRIMARY KEY("plan_id","admin_id")
);
--> statement-breakpoint
ALTER TABLE "ticket_plan_readers" ADD CONSTRAINT "ticket_plan_readers_plan_id_ticket_plans_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "ticket_plans"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ticket_plan_readers" ADD CONSTRAINT "ticket_plan_readers_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON ticket_plan_readers
FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
ALTER TABLE "ticket_plans" ADD COLUMN "conditions" jsonb DEFAULT '{"needs": "all", "of": []}' NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_plans" ALTER COLUMN "conditions" DROP DEFAULT;--> statement-breakpoint
UPDATE "ticket_plans" SET "conditions" = jsonb_build_object(
  'needs', 'all',
  'of', jsonb_build_array(jsonb_build_object('_tag', CASE "limit" WHEN 'until_reply' THEN 'Replied' ELSE 'Changed' END, 'isNot', true))
) WHERE "limit" <> 'always';--> statement-breakpoint
ALTER TABLE "ticket_plans" DROP COLUMN "limit";--> statement-breakpoint
DROP TYPE "plan_limit";--> statement-breakpoint
ALTER TABLE "ticket_plans" ADD COLUMN "tells_assignee" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_plans" ALTER COLUMN "tells_assignee" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "ticket_plans" ADD COLUMN "tells_department" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_plans" ALTER COLUMN "tells_department" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "ticket_rules" ADD COLUMN "tells_assignee" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_rules" ALTER COLUMN "tells_assignee" DROP DEFAULT;
