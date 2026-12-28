DELETE FROM "attempts";--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "task" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "matter" jsonb;