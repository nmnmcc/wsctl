CREATE TYPE "clearance_state" AS ENUM('waiting', 'sent', 'accepted', 'refused');--> statement-breakpoint
CREATE TABLE "clearances" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"system" text NOT NULL,
	"invoice_id" uuid NOT NULL,
	"correction_id" uuid,
	"document" jsonb NOT NULL,
	"is_held" boolean NOT NULL,
	"state" "clearance_state" DEFAULT 'waiting'::"clearance_state" NOT NULL,
	"ordered_at" timestamptz NOT NULL,
	"content" text,
	"memory" jsonb,
	"until" date,
	"written_at" timestamptz,
	"mark" jsonb,
	"reference" text,
	"registered" text,
	"detail" text,
	"due_at" timestamptz,
	"rests_until" timestamptz,
	"settled_at" timestamptz,
	CONSTRAINT "clearances_settled" CHECK (("state" in ('waiting', 'sent')) = ("settled_at" is null)),
	CONSTRAINT "clearances_due" CHECK ("settled_at" is null or "due_at" is null),
	CONSTRAINT "clearances_written" CHECK (num_nulls("content", "memory", "written_at") in (0, 3)),
	CONSTRAINT "clearances_sent" CHECK ("state" <> 'sent' or num_nulls("content", "reference", "due_at") = 0),
	CONSTRAINT "clearances_refused" CHECK ("state" = 'refused' or "detail" is null),
	CONSTRAINT "clearances_free" CHECK ("state" <> 'accepted' or not "is_held"),
	CONSTRAINT "clearances_registered" CHECK ("registered" is null or "state" = 'accepted')
);
--> statement-breakpoint
CREATE TABLE "held_mails" (
	"id" uuid PRIMARY KEY,
	"clearance_id" uuid NOT NULL,
	"job" bytea NOT NULL,
	"names" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "receiving" SET DEFAULT '{"format":null,"leitwegId":null,"reference":"","peppolId":null,"systemAddress":""}';--> statement-breakpoint
CREATE UNIQUE INDEX "clearances_once" ON "clearances" (coalesce("correction_id", "invoice_id")) WHERE "state" <> 'refused';--> statement-breakpoint
CREATE INDEX "clearances_invoice_id_index" ON "clearances" ("invoice_id");--> statement-breakpoint
CREATE INDEX "clearances_correction_id_index" ON "clearances" ("correction_id");--> statement-breakpoint
CREATE INDEX "clearances_system_id_index" ON "clearances" ("system","id");--> statement-breakpoint
CREATE INDEX "clearances_system_written_at_index" ON "clearances" ("system","written_at");--> statement-breakpoint
CREATE INDEX "clearances_due_at_index" ON "clearances" ("due_at");--> statement-breakpoint
CREATE INDEX "held_mails_clearance_id_index" ON "held_mails" ("clearance_id");--> statement-breakpoint
ALTER TABLE "clearances" ADD CONSTRAINT "clearances_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id");--> statement-breakpoint
ALTER TABLE "clearances" ADD CONSTRAINT "clearances_correction_id_corrections_id_fkey" FOREIGN KEY ("correction_id") REFERENCES "corrections"("id");--> statement-breakpoint
ALTER TABLE "held_mails" ADD CONSTRAINT "held_mails_clearance_id_clearances_id_fkey" FOREIGN KEY ("clearance_id") REFERENCES "clearances"("id");--> statement-breakpoint
ALTER TABLE "customers" DROP CONSTRAINT "customers_erased", ADD CONSTRAINT "customers_erased" CHECK (("status" = 'erased') = ("owner_id" is null) and ("status" = 'erased') = ("email" is null)
        and ("status" = 'erased') = ("name" = '')
        and ("status" <> 'erased' or "company" = '' and "address" is null and "closing" is null
          and "phone" is null and "tax_id" = '' and "confirmed_tax_id" is null and "local_rates" is null and "time_zone" is null
          and "payer_id" is null and "gateway" is null and "marketing" = 'none' and "news_on" is null and "last_login_at" is null
          and "receiving" ->> 'leitwegId' is null and "receiving" ->> 'reference' = ''
          and "receiving" ->> 'peppolId' is null and "receiving" ->> 'systemAddress' = ''));--> statement-breakpoint
-- Nobody has an address at a national system for invoices yet.
UPDATE "customers" SET "receiving" = "receiving" || '{"systemAddress":""}';
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "clearances" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "held_mails" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
