CREATE TABLE "push_browsers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"customer_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"public_key" bytea NOT NULL,
	"secret" bytea NOT NULL,
	"agreed_at" timestamptz NOT NULL,
	CONSTRAINT "push_browsers_customer_id_endpoint_unique" UNIQUE("customer_id","endpoint")
);
--> statement-breakpoint
CREATE TABLE "push_keys" (
	"id" boolean PRIMARY KEY DEFAULT true,
	"public_key" bytea NOT NULL,
	"sealed" bytea NOT NULL,
	CONSTRAINT "push_keys_one" CHECK ("id")
);
--> statement-breakpoint
CREATE INDEX "push_browsers_user_id_index" ON "push_browsers" ("user_id");--> statement-breakpoint
ALTER TABLE "push_browsers" ADD CONSTRAINT "push_browsers_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "push_browsers" ADD CONSTRAINT "push_browsers_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "push_browsers"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "push_keys"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
