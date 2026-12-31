ALTER TABLE "quotes" ADD COLUMN "remind_days" integer;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "remind_times" integer;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "told_on" date;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "closed_for" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "written_at" timestamptz DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" DROP COLUMN "reminded_of";--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_closed" CHECK ("closed_for" = '' or "stage" in ('on_hold', 'lost', 'withdrawn'));--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_reminder" CHECK (("remind_days" is null) = ("remind_times" is null));--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_remind_days" CHECK ("remind_days" between 0 and 3650);--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_remind_times" CHECK ("remind_times" between 1 and 5);