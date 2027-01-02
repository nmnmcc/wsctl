CREATE TABLE "expense_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"expense_id" uuid NOT NULL,
	"name" text NOT NULL,
	"size" bigint NOT NULL,
	"stored_as" text NOT NULL UNIQUE,
	"store_id" uuid,
	"scan" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"paid_on" date NOT NULL,
	"supplier" text NOT NULL,
	"description" text NOT NULL,
	"reference" text NOT NULL,
	"currency" text NOT NULL,
	"amount" bigint NOT NULL,
	"tax" bigint NOT NULL,
	"account" text,
	"gateway" text NOT NULL,
	"note" text NOT NULL,
	"supplier_invoice_id" uuid CONSTRAINT "expenses_of_invoice_once" UNIQUE,
	"admin_id" uuid,
	CONSTRAINT "expenses_amount" CHECK ("amount" <> 0),
	CONSTRAINT "expenses_tax" CHECK ("tax" between least("amount", 0) and greatest("amount", 0))
);
--> statement-breakpoint
CREATE INDEX "expense_files_expense_id_id_index" ON "expense_files" ("expense_id","id");--> statement-breakpoint
CREATE INDEX "expense_files_store_id_index" ON "expense_files" ("store_id");--> statement-breakpoint
CREATE INDEX "expense_files_stored_as_index" ON "expense_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "expenses_paid_on_id_index" ON "expenses" ("paid_on","id");--> statement-breakpoint
CREATE INDEX "expenses_admin_id_index" ON "expenses" ("admin_id");--> statement-breakpoint
CREATE INDEX "expenses_searchable" ON "expenses" USING gin (folded(coalesce("supplier", '') || ' ' || coalesce("description", '') || ' ' || coalesce("reference", '')) gin_trgm_ops);--> statement-breakpoint
ALTER TABLE "expense_files" ADD CONSTRAINT "expense_files_expense_id_expenses_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "expense_files" ADD CONSTRAINT "expense_files_store_id_stores_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id");--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_currency_currencies_code_fkey" FOREIGN KEY ("currency") REFERENCES "currencies"("code");--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_supplier_invoice_id_supplier_invoices_id_fkey" FOREIGN KEY ("supplier_invoice_id") REFERENCES "supplier_invoices"("id");--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "expenses"
	FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "expense_files"
	FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
-- What is bought goes to the account of what is given away until somebody names another.
UPDATE settings SET value = jsonb_set(value, '{bookAccounts,expenses}', value -> 'bookAccounts' -> 'grants')
    WHERE jsonb_typeof(value -> 'bookAccounts') = 'object';
--> statement-breakpoint
UPDATE setting_versions SET value = jsonb_set(value, '{bookAccounts,expenses}', value -> 'bookAccounts' -> 'grants')
    WHERE jsonb_typeof(value -> 'bookAccounts') = 'object';
--> statement-breakpoint
UPDATE setting_drafts SET value = jsonb_set(value, '{expenses}', value -> 'grants')
    WHERE rule = 'bookAccounts' AND jsonb_typeof(value) = 'object';
--> statement-breakpoint
UPDATE books_handovers SET accounts = jsonb_set(accounts, '{expenses}', accounts -> 'grants');
