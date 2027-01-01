ALTER TABLE "submissions" ADD COLUMN "transaction_id" uuid;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "amount" bigint;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "document" text;--> statement-breakpoint
ALTER TABLE "submissions" DROP CONSTRAINT "submissions_once";--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_once" UNIQUE NULLS NOT DISTINCT("bookkeeper","invoice_id","correction_id","transaction_id");--> statement-breakpoint
CREATE INDEX "submissions_transaction_id_invoice_id_index" ON "submissions" ("transaction_id","invoice_id");--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_allocation" FOREIGN KEY ("transaction_id","invoice_id") REFERENCES "allocations"("transaction_id","invoice_id");--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_amount" CHECK (("transaction_id" is null) = ("amount" is null) and "amount" is distinct from 0);--> statement-breakpoint
ALTER TABLE "submissions" DROP CONSTRAINT "submissions_customer", ADD CONSTRAINT "submissions_customer" CHECK (case when "transaction_id" is null then "state" <> 'entered' or "customer" is not null
        else num_nonnulls("customer", "document", "address") = 0 end);