ALTER TABLE "products" ADD COLUMN "needs_nothing" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "left_to_staff_at" timestamptz;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_nothing" CHECK (not "needs_nothing" or ("module" is null and "feature" is null));