CREATE TABLE "site_certificates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"service_id" uuid NOT NULL,
	"supplier" text NOT NULL,
	"code" text NOT NULL,
	"months" integer NOT NULL,
	"way" text NOT NULL,
	"names" jsonb NOT NULL,
	"request" text NOT NULL,
	"key" bytea,
	"proof" text NOT NULL,
	"approver" text,
	"applicant" jsonb NOT NULL,
	"place_id" uuid,
	"step" text NOT NULL,
	"reference" text,
	"proofs" jsonb DEFAULT '[]' NOT NULL,
	"is_entered" boolean DEFAULT false NOT NULL,
	"chain" text,
	"issuer" text,
	"valid_from" timestamptz,
	"valid_until" timestamptz,
	"order_until" timestamptz,
	"installed_at" timestamptz,
	"trouble" text,
	"started_at" timestamptz NOT NULL,
	"asked_at" timestamptz,
	"told_at" timestamptz,
	"next_at" timestamptz,
	CONSTRAINT "site_certificates_issued" CHECK (num_nonnulls("chain", "issuer", "valid_from", "valid_until", "order_until") = case "step" when 'done' then 5 else 0 end),
	CONSTRAINT "site_certificates_installed" CHECK ("installed_at" is null or "step" = 'done')
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "certificate" jsonb;--> statement-breakpoint
CREATE INDEX "site_certificates_service_id_index" ON "site_certificates" ("service_id");--> statement-breakpoint
CREATE INDEX "site_certificates_place_id_index" ON "site_certificates" ("place_id");--> statement-breakpoint
CREATE INDEX "site_certificates_next_at_index" ON "site_certificates" ("next_at") WHERE "next_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "site_certificates_under_way" ON "site_certificates" ("service_id") WHERE "step" in ('ordering', 'proving');--> statement-breakpoint
ALTER TABLE "site_certificates" ADD CONSTRAINT "site_certificates_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "site_certificates" ADD CONSTRAINT "site_certificates_place_id_services_id_fkey" FOREIGN KEY ("place_id") REFERENCES "services"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_certificate" CHECK ("certificate" is null or "needs_nothing");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "site_certificates" FOR EACH STATEMENT EXECUTE FUNCTION note_change();