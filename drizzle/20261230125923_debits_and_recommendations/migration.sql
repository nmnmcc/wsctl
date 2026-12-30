ALTER TYPE "daily_task" ADD VALUE 'debits' BEFORE 'settlements';--> statement-breakpoint
ALTER TYPE "queue_kind" ADD VALUE 'DebitFile' BEFORE 'TaxReturn';--> statement-breakpoint
CREATE TABLE "product_recommendations" (
	"product_id" uuid,
	"recommended_id" uuid,
	"position" integer NOT NULL,
	"reason" jsonb DEFAULT '{}' NOT NULL,
	CONSTRAINT "product_recommendations_pkey" PRIMARY KEY("product_id","recommended_id"),
	CONSTRAINT "product_recommendations_other" CHECK ("product_id" <> "recommended_id")
);
--> statement-breakpoint
CREATE TABLE "debit_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"name" text NOT NULL UNIQUE,
	"gateway" text NOT NULL,
	"creditor" jsonb NOT NULL,
	"day" date NOT NULL,
	"hand_in_by" date NOT NULL,
	"made_at" timestamptz NOT NULL,
	"admin_id" uuid,
	"handed_in_at" timestamptz,
	"collected_at" timestamptz
);
--> statement-breakpoint
CREATE TABLE "debits" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"customer_id" uuid NOT NULL,
	"gateway" text NOT NULL,
	"mandate_id" uuid,
	"payable_id" uuid NOT NULL,
	"text" text NOT NULL,
	"amount" bigint NOT NULL,
	"due_on" date NOT NULL,
	"file_id" uuid,
	"state" text DEFAULT 'waiting' NOT NULL,
	"returned" text,
	"created_at" timestamptz NOT NULL,
	CONSTRAINT "debits_amount" CHECK ("amount" > 0),
	CONSTRAINT "debits_filed" CHECK (("file_id" is null) = ("state" in ('waiting', 'dropped'))),
	CONSTRAINT "debits_returned" CHECK (("returned" is not null) = ("state" = 'returned'))
);
--> statement-breakpoint
CREATE TABLE "mandates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"customer_id" uuid,
	"gateway" text NOT NULL,
	"reference" text NOT NULL UNIQUE,
	"creditor" jsonb NOT NULL,
	"holder" text NOT NULL,
	"number" bytea NOT NULL,
	"ending" text NOT NULL,
	"address" jsonb,
	"signed_at" timestamptz NOT NULL,
	"ip" text NOT NULL,
	"language" text NOT NULL,
	"agreement" text NOT NULL,
	"last_used_on" date,
	"ended_at" timestamptz
);
--> statement-breakpoint
CREATE INDEX "product_recommendations_recommended_id_index" ON "product_recommendations" ("recommended_id");--> statement-breakpoint
CREATE INDEX "debits_customer_id_index" ON "debits" ("customer_id");--> statement-breakpoint
CREATE INDEX "debits_mandate_id_index" ON "debits" ("mandate_id");--> statement-breakpoint
CREATE INDEX "debits_file_id_index" ON "debits" ("file_id");--> statement-breakpoint
CREATE UNIQUE INDEX "debits_under_way" ON "debits" ("payable_id") WHERE "state" in ('waiting', 'filed');--> statement-breakpoint
CREATE INDEX "mandates_customer_id_index" ON "mandates" ("customer_id");--> statement-breakpoint
CREATE INDEX "mandates_gateway_index" ON "mandates" ("gateway");--> statement-breakpoint
ALTER TABLE "product_recommendations" ADD CONSTRAINT "product_recommendations_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "product_recommendations" ADD CONSTRAINT "product_recommendations_recommended_id_products_id_fkey" FOREIGN KEY ("recommended_id") REFERENCES "products"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "debit_files" ADD CONSTRAINT "debit_files_gateway_gateways_name_fkey" FOREIGN KEY ("gateway") REFERENCES "gateways"("name");--> statement-breakpoint
ALTER TABLE "debit_files" ADD CONSTRAINT "debit_files_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "debits" ADD CONSTRAINT "debits_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "debits" ADD CONSTRAINT "debits_gateway_gateways_name_fkey" FOREIGN KEY ("gateway") REFERENCES "gateways"("name");--> statement-breakpoint
ALTER TABLE "debits" ADD CONSTRAINT "debits_mandate_id_mandates_id_fkey" FOREIGN KEY ("mandate_id") REFERENCES "mandates"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "debits" ADD CONSTRAINT "debits_file_id_debit_files_id_fkey" FOREIGN KEY ("file_id") REFERENCES "debit_files"("id");--> statement-breakpoint
ALTER TABLE "mandates" ADD CONSTRAINT "mandates_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "mandates" ADD CONSTRAINT "mandates_gateway_gateways_name_fkey" FOREIGN KEY ("gateway") REFERENCES "gateways"("name");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "debit_files" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "debits" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "mandates" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "product_recommendations" FOR EACH STATEMENT EXECUTE FUNCTION note_change();