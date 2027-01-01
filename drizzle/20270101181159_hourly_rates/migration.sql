ALTER TABLE "customer_groups" ADD COLUMN "hourly_rate" bigint;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "hourly_rate" bigint;--> statement-breakpoint
ALTER TABLE "billables" ADD COLUMN "done_on" date;--> statement-breakpoint
ALTER TABLE "customer_groups" ADD CONSTRAINT "customer_groups_hourly_rate" CHECK ("hourly_rate" >= 0);--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_hourly_rate" CHECK ("hourly_rate" >= 0);--> statement-breakpoint
ALTER TABLE "billables" ADD CONSTRAINT "billables_done_once" CHECK ("done_on" is null or coalesce("plan" ->> '_tag', '') <> 'Every');--> statement-breakpoint
-- What an hour costs is for every customer now, and not for projects alone.
UPDATE "settings" SET "value" = ("value" - 'projectRate') || jsonb_build_object('hourlyRate', "value" -> 'projectRate')
WHERE "value" ? 'projectRate';--> statement-breakpoint
UPDATE "setting_versions" SET
	"value" = ("value" - 'projectRate') || jsonb_build_object('hourlyRate', "value" -> 'projectRate'),
	"rules" = array_replace("rules", 'projectRate', 'hourlyRate')
WHERE "value" ? 'projectRate';--> statement-breakpoint
UPDATE "setting_drafts" SET "rule" = 'hourlyRate' WHERE "rule" = 'projectRate';
