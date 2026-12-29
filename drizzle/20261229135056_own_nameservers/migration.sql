ALTER TABLE "products" ADD COLUMN "nameservers" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "tlds" ADD COLUMN "nameservers" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "awaits_hosting" boolean DEFAULT false NOT NULL;