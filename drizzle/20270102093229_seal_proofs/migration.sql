ALTER TABLE "backup_plan" ADD COLUMN "seal_proven_at" timestamptz;--> statement-breakpoint
-- Nobody has shown a key that is there already. Copies neither go on being sealed for it nor become readable unasked, so none
-- are made, and Health says so until somebody sets them up again.
UPDATE "backup_plan" SET "sealed_for" = NULL, "store_id" = NULL, "sftp" = NULL, "in_directory" = false WHERE "sealed_for" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "backup_plan" ADD CONSTRAINT "backup_plan_seal" CHECK (("sealed_for" IS NULL) = ("seal_proven_at" IS NULL));