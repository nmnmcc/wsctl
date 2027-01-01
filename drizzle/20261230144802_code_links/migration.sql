CREATE TABLE "code_links" (
	"domain_id" uuid PRIMARY KEY,
	"customer_id" uuid NOT NULL,
	"digest" bytea NOT NULL,
	"recipient" text NOT NULL,
	"until" date NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "code_links_digest_index" ON "code_links" ("digest");--> statement-breakpoint
CREATE INDEX "code_links_customer_id_index" ON "code_links" ("customer_id");--> statement-breakpoint
ALTER TABLE "code_links" ADD CONSTRAINT "code_links_domain_id_domains_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "domains"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "code_links" ADD CONSTRAINT "code_links_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "code_links" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
