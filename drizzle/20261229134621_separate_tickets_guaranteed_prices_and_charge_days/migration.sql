CREATE TABLE "ticket_merger_records" (
	"merger_id" uuid NOT NULL,
	"holder" text NOT NULL,
	"key" jsonb NOT NULL,
	"is_own" boolean NOT NULL,
	"was" jsonb NOT NULL,
	"became" jsonb
);
--> statement-breakpoint
CREATE TABLE "ticket_mergers" (
	"id" uuid PRIMARY KEY,
	"customer_id" uuid,
	"remaining_id" uuid NOT NULL,
	"former" jsonb NOT NULL,
	"until" date NOT NULL,
	"turn" bigint GENERATED ALWAYS AS IDENTITY (sequence name "ticket_mergers_turn_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1)
);
--> statement-breakpoint
CREATE TABLE "ticket_orders" (
	"order_id" uuid PRIMARY KEY,
	"ticket_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "charge_day" integer;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "price_guaranteed_until" date;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "charge_on" date;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "price_guaranteed_until" date;--> statement-breakpoint
CREATE INDEX "ticket_merger_records_merger_id_holder_index" ON "ticket_merger_records" ("merger_id","holder");--> statement-breakpoint
CREATE INDEX "ticket_mergers_customer_id_index" ON "ticket_mergers" ("customer_id");--> statement-breakpoint
CREATE INDEX "ticket_orders_ticket_id_index" ON "ticket_orders" ("ticket_id");--> statement-breakpoint
ALTER TABLE "ticket_merger_records" ADD CONSTRAINT "ticket_merger_records_merger_id_ticket_mergers_id_fkey" FOREIGN KEY ("merger_id") REFERENCES "ticket_mergers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ticket_mergers" ADD CONSTRAINT "ticket_mergers_id_ticket_aliases_id_fkey" FOREIGN KEY ("id") REFERENCES "ticket_aliases"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ticket_mergers" ADD CONSTRAINT "ticket_mergers_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ticket_orders" ADD CONSTRAINT "ticket_orders_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ticket_orders" ADD CONSTRAINT "ticket_orders_ticket_id_tickets_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_charge_day" CHECK ("charge_day" between 1 and 31);