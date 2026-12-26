ALTER TYPE "daily_task" ADD VALUE 'remind_kept' BEFORE 'resume';--> statement-breakpoint
ALTER TYPE "daily_task" ADD VALUE 'delete_kept' BEFORE 'resume';--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "kept_until" date;
