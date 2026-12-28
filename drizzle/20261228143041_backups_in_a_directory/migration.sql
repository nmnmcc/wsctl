ALTER TABLE "backup_plan" DROP CONSTRAINT "backup_plan_elsewhere";--> statement-breakpoint
ALTER TABLE "backup_plan" ADD COLUMN "in_directory" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "backup_plan" DROP CONSTRAINT "backup_plan_one_target", ADD CONSTRAINT "backup_plan_one_target" CHECK (num_nonnulls("store_id", "sftp") + "in_directory"::int + "is_elsewhere"::int <= 1);