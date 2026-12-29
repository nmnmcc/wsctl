ALTER TYPE "queue_kind" ADD VALUE 'DataRequest' BEFORE 'Quote';--> statement-breakpoint
CREATE TABLE "data_requests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"customer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"words" text NOT NULL,
	"due_on" date NOT NULL,
	"postponed_for" text,
	"answer" jsonb,
	"answered_at" timestamptz,
	"admin_id" uuid,
	"created_at" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "data_requests_answered" CHECK (("answer" is null) = ("answered_at" is null)),
	CONSTRAINT "data_requests_answer" CHECK ("answer" ->> '_tag' <> case "kind" when 'access' then 'Declined' else 'Told' end)
);
--> statement-breakpoint
CREATE INDEX "data_requests_customer_id_index" ON "data_requests" ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "data_requests_waiting" ON "data_requests" ("customer_id","kind") WHERE "answer" is null;--> statement-breakpoint
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id");--> statement-breakpoint
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "data_requests" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
