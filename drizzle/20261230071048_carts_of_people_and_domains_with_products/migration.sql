CREATE TABLE "carts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"user_id" uuid NOT NULL UNIQUE,
	"customer_id" uuid NOT NULL,
	"contents" jsonb NOT NULL,
	"changed_at" timestamptz NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "included_domain" jsonb;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "included_in" uuid;--> statement-breakpoint
CREATE INDEX "carts_customer_id_index" ON "carts" ("customer_id");--> statement-breakpoint
CREATE INDEX "carts_changed_at_index" ON "carts" ("changed_at");--> statement-breakpoint
CREATE INDEX "domains_included_in_index" ON "domains" ("included_in") WHERE "included_in" is not null;--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_included_in_services_id_fkey" FOREIGN KEY ("included_in") REFERENCES "services"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "carts"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
