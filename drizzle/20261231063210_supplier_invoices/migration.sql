CREATE TYPE "bill_kind" AS ENUM('invoice', 'credit_note', 'debit_note');--> statement-breakpoint
ALTER TYPE "file_kind" ADD VALUE 'suppliers';--> statement-breakpoint
CREATE TABLE "arrivals" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"source" text NOT NULL,
	"reference" text NOT NULL,
	"seen_at" timestamptz NOT NULL,
	CONSTRAINT "arrivals_once" UNIQUE("source","reference")
);
--> statement-breakpoint
CREATE TABLE "inboxes" (
	"source" text PRIMARY KEY,
	"looked_at" timestamptz,
	"due_at" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"invoice_id" uuid NOT NULL,
	"name" text NOT NULL,
	"size" bigint NOT NULL,
	"stored_as" text NOT NULL UNIQUE,
	"store_id" uuid,
	"scan" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_invoices" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"arrival_id" uuid NOT NULL CONSTRAINT "supplier_invoices_once" UNIQUE,
	"kind" "bill_kind" NOT NULL,
	"number" text NOT NULL,
	"supplier" text NOT NULL,
	"supplier_tax_id" text,
	"issued_on" date NOT NULL,
	"due_on" date,
	"total" jsonb NOT NULL,
	"arrived_at" timestamptz NOT NULL,
	"forwarded_to" text,
	"forwarded_at" timestamptz,
	CONSTRAINT "supplier_invoices_forwarded" CHECK ("forwarded_at" is null or "forwarded_to" is not null)
);
--> statement-breakpoint
CREATE INDEX "supplier_files_invoice_id_id_index" ON "supplier_files" ("invoice_id","id");--> statement-breakpoint
CREATE INDEX "supplier_files_store_id_index" ON "supplier_files" ("store_id");--> statement-breakpoint
CREATE INDEX "supplier_files_stored_as_index" ON "supplier_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "supplier_invoices_id_index" ON "supplier_invoices" ("id") WHERE "forwarded_to" is not null and "forwarded_at" is null;--> statement-breakpoint
ALTER TABLE "supplier_files" ADD CONSTRAINT "supplier_files_invoice_id_supplier_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "supplier_invoices"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "supplier_files" ADD CONSTRAINT "supplier_files_store_id_stores_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id");--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_arrival_id_arrivals_id_fkey" FOREIGN KEY ("arrival_id") REFERENCES "arrivals"("id");