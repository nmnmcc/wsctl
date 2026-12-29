ALTER TABLE "quotes" ADD COLUMN "openings" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "opened_at" timestamptz;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_openings" CHECK (("openings" > 0) = ("opened_at" is not null));