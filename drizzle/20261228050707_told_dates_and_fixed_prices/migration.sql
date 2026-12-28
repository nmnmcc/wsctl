ALTER TABLE "prices" ADD COLUMN "is_fixed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- What was tried before is only counted anew. The jobs themselves are in the queue.
DELETE FROM "attempts";--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "task" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "matter" jsonb;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "subject" text NOT NULL;--> statement-breakpoint
ALTER TABLE "setting_plans" ADD COLUMN "tells_customers" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "setting_versions" ADD COLUMN "tells_customers" boolean DEFAULT false NOT NULL;