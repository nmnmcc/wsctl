ALTER TABLE "shared_secrets" ADD COLUMN "digest" bytea;--> statement-breakpoint
ALTER TABLE "shared_secrets" ADD COLUMN "sealed" bytea;--> statement-breakpoint
UPDATE "shared_secrets" SET "digest" = "kept" WHERE "application_id" IS NOT NULL;--> statement-breakpoint
UPDATE "shared_secrets" SET "sealed" = "kept" WHERE "hook_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "shared_secrets" DROP COLUMN "kept";--> statement-breakpoint
ALTER TABLE "shared_secrets" ADD CONSTRAINT "shared_secrets_as_owner_needs" CHECK (num_nonnulls("application_id", "digest") <> 1 and num_nonnulls("hook_id", "sealed") <> 1);