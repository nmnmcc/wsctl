CREATE TYPE "mail_filter_field" AS ENUM('sender', 'subject', 'text');--> statement-breakpoint
CREATE TYPE "mail_filter_operator" AS ENUM('is', 'domain', 'contains', 'begins');--> statement-breakpoint
ALTER TABLE "mail_filters" ADD COLUMN "field" "mail_filter_field";--> statement-breakpoint
ALTER TABLE "mail_filters" ADD COLUMN "operator" "mail_filter_operator";--> statement-breakpoint
UPDATE "mail_filters" SET
  "field" = CASE "kind" WHEN 'sender' THEN 'sender' WHEN 'text' THEN 'text' ELSE 'subject' END::"mail_filter_field",
  "operator" = CASE
    WHEN "kind" = 'sender' AND "value" LIKE '@%' THEN 'domain'
    WHEN "kind" = 'sender' THEN 'is'
    WHEN "kind" = 'subject_start' THEN 'begins'
    ELSE 'contains'
  END::"mail_filter_operator",
  "value" = CASE WHEN "kind" = 'sender' THEN ltrim("value", '@') ELSE "value" END;--> statement-breakpoint
ALTER TABLE "mail_filters" ALTER COLUMN "field" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "mail_filters" ALTER COLUMN "operator" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "reply_times" ADD COLUMN "time_zone" text;--> statement-breakpoint
ALTER TABLE "mail_filters" DROP COLUMN "kind";--> statement-breakpoint
CREATE UNIQUE INDEX "mail_filters_taken" ON "mail_filters" ("field","operator",lower("value"));--> statement-breakpoint
DROP TYPE "mail_filter_kind";
