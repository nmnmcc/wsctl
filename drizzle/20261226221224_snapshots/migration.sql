ALTER TABLE "site_backup_runs" ADD COLUMN "reinstalls" jsonb;--> statement-breakpoint
ALTER TABLE "site_backup_runs" ADD COLUMN "expires_at" timestamptz;--> statement-breakpoint
CREATE INDEX "site_backup_runs_expires_at_index" ON "site_backup_runs" ("expires_at") WHERE "expires_at" is not null;