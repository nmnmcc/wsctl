ALTER TABLE "tickets" ADD COLUMN "invoice_id" uuid;--> statement-breakpoint
CREATE INDEX "tickets_invoice_id_index" ON "tickets" ("invoice_id");--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_requester", ADD CONSTRAINT "tickets_requester" CHECK (case when "customer_id" is null
        then num_nulls("guest_name", "guest_email", "access_key") = 0 and num_nonnulls("contact_id", "service_id", "invoice_id") = 0
        else num_nonnulls("guest_name", "guest_email", "access_key", "opener_key", "access_ends_at") = 0 end);