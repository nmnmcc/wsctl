ALTER TABLE "account_checks" ADD COLUMN "others" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "account_checks" ALTER COLUMN "others" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "max_storage" integer;--> statement-breakpoint
ALTER TABLE "servers" ADD CONSTRAINT "servers_max_storage" CHECK ("max_storage" between 1 and 100);--> statement-breakpoint
ALTER TABLE "account_checks" DROP CONSTRAINT "account_checks_counts", ADD CONSTRAINT "account_checks_counts" CHECK ("accounts" >= 0 AND "others" >= 0 AND "differences" >= 0);