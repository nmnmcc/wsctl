CREATE TABLE "held_tickets" (
	"invoice_id" uuid PRIMARY KEY,
	"ticket_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE INDEX "held_tickets_ticket_id_index" ON "held_tickets" ("ticket_id");--> statement-breakpoint
ALTER TABLE "held_tickets" ADD CONSTRAINT "held_tickets_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "held_tickets" ADD CONSTRAINT "held_tickets_ticket_id_tickets_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "held_tickets"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
