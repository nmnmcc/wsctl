ALTER TYPE "document_kind" ADD VALUE 'self_billing';--> statement-breakpoint
-- A value that is added to an enumeration cannot be used before the end of the transaction, so the counter is of a new one.
ALTER TYPE "counter" RENAME TO "counter_before";--> statement-breakpoint
CREATE TYPE "counter" AS ENUM('invoice', 'proforma', 'credit_note', 'debit_note', 'self_billing', 'ticket');--> statement-breakpoint
ALTER TABLE "counters" ALTER COLUMN "name" SET DATA TYPE "counter" USING "name"::text::"counter";--> statement-breakpoint
DROP TYPE "counter_before";--> statement-breakpoint
INSERT INTO counters (name, last) VALUES ('self_billing', 0);--> statement-breakpoint
CREATE TABLE "self_billings" (
	"payout_id" uuid PRIMARY KEY,
	"number" text NOT NULL CONSTRAINT "self_billings_number_taken" UNIQUE,
	"issued_on" date NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"language" text NOT NULL,
	"supplier" jsonb NOT NULL,
	"recipient" jsonb NOT NULL,
	"charges" jsonb NOT NULL,
	"reverse_charge" boolean NOT NULL,
	"electronic" jsonb,
	CONSTRAINT "self_billings_days" CHECK ("starts_on" <= "ends_on"),
	CONSTRAINT "self_billings_charges" CHECK (taxes_of("charges") >= 0),
	CONSTRAINT "self_billings_reversed" CHECK (not "reverse_charge" or taxes_of("charges") = 0)
);
--> statement-breakpoint
ALTER TABLE "affiliates" ADD COLUMN "billing" jsonb;--> statement-breakpoint
ALTER TABLE "self_billings" ADD CONSTRAINT "self_billings_payout_id_payouts_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "payouts"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON self_billings
    FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON self_billings FOR EACH ROW
    EXECUTE FUNCTION refuse('self_billings_append_only', 'self-billed invoices are only ever added');
--> statement-breakpoint
-- An affiliate may become another one, as two accounts can become one.
CREATE TRIGGER append_only BEFORE DELETE OR UPDATE OF id, amount, reference, paid_on, created_at ON payouts FOR EACH ROW
    EXECUTE FUNCTION refuse('payouts_append_only', 'what affiliates got is only ever added');
--> statement-breakpoint
-- Until somebody names other accounts, commission is booked where all credit is that was given away.
UPDATE settings SET value = jsonb_set(value, '{bookAccounts}', value -> 'bookAccounts' || jsonb_build_object(
        'commission', value -> 'bookAccounts' -> 'grants', 'commissionAbroad', value -> 'bookAccounts' -> 'grants',
        'inputTax', value -> 'bookAccounts' -> 'tax'))
    WHERE jsonb_typeof(value -> 'bookAccounts') = 'object';
--> statement-breakpoint
UPDATE setting_versions SET value = jsonb_set(value, '{bookAccounts}', value -> 'bookAccounts' || jsonb_build_object(
        'commission', value -> 'bookAccounts' -> 'grants', 'commissionAbroad', value -> 'bookAccounts' -> 'grants',
        'inputTax', value -> 'bookAccounts' -> 'tax'))
    WHERE jsonb_typeof(value -> 'bookAccounts') = 'object';
--> statement-breakpoint
UPDATE setting_drafts SET value = value || jsonb_build_object(
        'commission', value -> 'grants', 'commissionAbroad', value -> 'grants', 'inputTax', value -> 'tax')
    WHERE rule = 'bookAccounts' AND jsonb_typeof(value) = 'object';
--> statement-breakpoint
UPDATE books_handovers SET accounts = accounts || jsonb_build_object(
        'commission', accounts -> 'grants', 'commissionAbroad', accounts -> 'grants', 'inputTax', accounts -> 'tax');
