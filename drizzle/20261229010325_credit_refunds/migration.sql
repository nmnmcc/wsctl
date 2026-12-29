CREATE TABLE "credit_refunds" (
	"entry_id" uuid PRIMARY KEY,
	"payment_id" uuid NOT NULL,
	"outcome" text
);
--> statement-breakpoint
CREATE INDEX "credit_refunds_payment_id_index" ON "credit_refunds" ("payment_id");--> statement-breakpoint
ALTER TABLE "credit_refunds" ADD CONSTRAINT "credit_refunds_entry_id_credit_entries_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "credit_entries"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "credit_refunds" ADD CONSTRAINT "credit_refunds_payment_id_transactions_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "transactions"("id") ON DELETE CASCADE;