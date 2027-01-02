CREATE TABLE "acceptances" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"customer_id" uuid NOT NULL,
	"order_id" uuid UNIQUE,
	"quote_id" uuid UNIQUE,
	"page_version_id" uuid,
	"url" text,
	"language" text NOT NULL,
	"user_id" uuid,
	"accepted_at" timestamptz NOT NULL,
	CONSTRAINT "acceptances_of_one" CHECK (num_nonnulls("page_version_id", "url") = 1),
	CONSTRAINT "acceptances_with_one" CHECK (num_nonnulls("order_id", "quote_id") <= 1)
);
--> statement-breakpoint
CREATE TABLE "own_pages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"slug" text NOT NULL CONSTRAINT "own_pages_slug_taken" UNIQUE,
	"use" jsonb NOT NULL,
	"title" jsonb NOT NULL,
	"blocks" jsonb NOT NULL,
	"search_texts" jsonb NOT NULL,
	"saved_at" timestamptz NOT NULL,
	"is_shown" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "page_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"page_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"title" jsonb NOT NULL,
	"blocks" jsonb NOT NULL,
	"search_texts" jsonb NOT NULL,
	"published_at" timestamptz NOT NULL,
	"admin_id" uuid,
	CONSTRAINT "page_versions_page_id_number_unique" UNIQUE("page_id","number")
);
--> statement-breakpoint
CREATE INDEX "acceptances_customer_id_index" ON "acceptances" ("customer_id");--> statement-breakpoint
CREATE INDEX "acceptances_page_version_id_index" ON "acceptances" ("page_version_id");--> statement-breakpoint
CREATE INDEX "acceptances_user_id_index" ON "acceptances" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "own_pages_use_taken" ON "own_pages" (("use"->>'_tag')) WHERE "use"->>'_tag' <> 'Ordinary';--> statement-breakpoint
CREATE INDEX "page_versions_admin_id_index" ON "page_versions" ("admin_id");--> statement-breakpoint
ALTER TABLE "acceptances" ADD CONSTRAINT "acceptances_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "acceptances" ADD CONSTRAINT "acceptances_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "acceptances" ADD CONSTRAINT "acceptances_quote_id_quotes_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "acceptances" ADD CONSTRAINT "acceptances_page_version_id_page_versions_id_fkey" FOREIGN KEY ("page_version_id") REFERENCES "page_versions"("id");--> statement-breakpoint
ALTER TABLE "acceptances" ADD CONSTRAINT "acceptances_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "page_versions" ADD CONSTRAINT "page_versions_page_id_own_pages_id_fkey" FOREIGN KEY ("page_id") REFERENCES "own_pages"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "page_versions" ADD CONSTRAINT "page_versions_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "own_pages" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "page_versions" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "acceptances" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
