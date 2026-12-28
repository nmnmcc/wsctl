CREATE TABLE "receipt_addresses" (
	"payable_id" uuid PRIMARY KEY,
	"customer_id" uuid NOT NULL,
	"email" text NOT NULL,
	"language" text NOT NULL,
	"created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_links" DROP COLUMN "receipt_to";--> statement-breakpoint
CREATE INDEX "receipt_addresses_customer_id_index" ON "receipt_addresses" ("customer_id");--> statement-breakpoint
ALTER TABLE "receipt_addresses" ADD CONSTRAINT "receipt_addresses_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "receipt_addresses" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
