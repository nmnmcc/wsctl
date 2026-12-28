ALTER TABLE "quotes" ADD COLUMN "told" jsonb;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_told" CHECK ("told" is null or "stage" = 'accepted');