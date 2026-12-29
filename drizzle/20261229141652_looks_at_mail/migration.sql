-- Every name is looked at again on the next day.
DELETE FROM "looks";--> statement-breakpoint
ALTER TABLE "hosted_looks" ADD COLUMN "mail_leading" "leading" NOT NULL;--> statement-breakpoint
ALTER TABLE "looks" ADD COLUMN "answering" jsonb;--> statement-breakpoint
ALTER TABLE "looks" ADD COLUMN "mail_servers" jsonb;