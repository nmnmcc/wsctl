ALTER TABLE "backup_plan" ADD COLUMN "hour" integer;--> statement-breakpoint
ALTER TABLE "backup_plan" ADD CONSTRAINT "backup_plan_hour" CHECK ("hour" BETWEEN 0 AND 23);