CREATE TABLE "restorations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"made_at" timestamptz NOT NULL,
	"at" timestamptz DEFAULT now() NOT NULL,
	"files_at" timestamptz,
	"ended_at" timestamptz
);
--> statement-breakpoint
ALTER TABLE "backup_plan" ADD COLUMN "every" integer;--> statement-breakpoint
ALTER TABLE "backup_plan" ADD COLUMN "sealed_for" text;--> statement-breakpoint
ALTER TABLE "backup_plan" ADD COLUMN "with_stores" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "backup_plan" ADD COLUMN "is_tested" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "backup_runs" ADD COLUMN "test" jsonb;--> statement-breakpoint
ALTER TABLE "backup_plan" DROP COLUMN "restored_on";--> statement-breakpoint
UPDATE "backup_plan" SET "every" = 24 WHERE "hour" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "backup_plan" ADD CONSTRAINT "backup_plan_every" CHECK (24 % "every" = 0);--> statement-breakpoint
ALTER TABLE "backup_plan" ADD CONSTRAINT "backup_plan_hours" CHECK (("hour" IS NULL) = ("every" IS NULL));--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "restorations" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
UPDATE "activities" SET "activity" = CASE WHEN "activity" ->> 'where' IS NULL THEN '{"_tag": "BackupsStopped"}' ELSE "activity" || '{"isSealed": false}' END
WHERE "activity" ->> '_tag' = 'BackupsPlanned';
