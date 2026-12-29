ALTER TABLE "currencies" ADD COLUMN "published_by" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "nameservers" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "tlds" ADD COLUMN "nameservers" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "awaits_hosting" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "currencies" ADD CONSTRAINT "currencies_published_by" CHECK ("published_by" is null or "published" is not null);