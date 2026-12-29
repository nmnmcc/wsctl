CREATE TABLE "ticket_orders" (
	"order_id" uuid PRIMARY KEY,
	"ticket_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ticket_orders_ticket_id_index" ON "ticket_orders" ("ticket_id");--> statement-breakpoint
ALTER TABLE "ticket_orders" ADD CONSTRAINT "ticket_orders_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ticket_orders" ADD CONSTRAINT "ticket_orders_ticket_id_tickets_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE;