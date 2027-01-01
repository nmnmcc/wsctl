ALTER TABLE "domains" ADD COLUMN "registrant_change" jsonb;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "movable_from" date;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_registrant_change" CHECK ("registrant_change" is null or "registrar" is not null);