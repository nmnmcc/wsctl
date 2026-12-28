CREATE TYPE "mailing_kind" AS ENUM('notice', 'news', 'offer');--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "kind" "mailing_kind";--> statement-breakpoint
ALTER TABLE "follow_ups" ADD COLUMN "kind" "mailing_kind";--> statement-breakpoint
ALTER TABLE "follow_ups" ADD COLUMN "admin_id" uuid;--> statement-breakpoint
-- What was "news or offer" is an offer from now on. Whichever it is, only those get it who want such mails.
UPDATE "campaigns" SET "kind" = CASE WHEN "is_marketing" THEN 'offer' ELSE 'notice' END::"mailing_kind";--> statement-breakpoint
UPDATE "follow_ups" SET "kind" = CASE WHEN "is_marketing" THEN 'offer' ELSE 'notice' END::"mailing_kind";--> statement-breakpoint
-- The mails in the log say the same of themselves, and can be sent once more.
UPDATE "email_logs"
SET "content" = ("content" - 'isMarketing')
  || jsonb_build_object('kind', CASE WHEN ("content" ->> 'isMarketing')::boolean THEN 'offer' ELSE 'notice' END)
WHERE "content" ->> '_tag' = 'Custom';--> statement-breakpoint
ALTER TABLE "campaigns" ALTER COLUMN "kind" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "follow_ups" ALTER COLUMN "kind" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" DROP COLUMN "is_marketing";--> statement-breakpoint
ALTER TABLE "follow_ups" DROP COLUMN "is_marketing";--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL;
