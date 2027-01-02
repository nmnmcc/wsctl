ALTER TABLE "products" ADD COLUMN "ways" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "ways" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
UPDATE "product_versions" SET "value" = '{"ways":[]}'::jsonb || "value";
