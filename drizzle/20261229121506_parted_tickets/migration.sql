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
CREATE INDEX "ticket_merger_records_merger_id_holder_index" ON "ticket_merger_records" ("merger_id","holder");--> statement-breakpoint
CREATE INDEX "ticket_mergers_customer_id_index" ON "ticket_mergers" ("customer_id");--> statement-breakpoint
ALTER TABLE "ticket_merger_records" ADD CONSTRAINT "ticket_merger_records_merger_id_ticket_mergers_id_fkey" FOREIGN KEY ("merger_id") REFERENCES "ticket_mergers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ticket_mergers" ADD CONSTRAINT "ticket_mergers_id_ticket_aliases_id_fkey" FOREIGN KEY ("id") REFERENCES "ticket_aliases"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ticket_mergers" ADD CONSTRAINT "ticket_mergers_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;