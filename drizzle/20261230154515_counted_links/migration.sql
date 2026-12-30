CREATE TABLE "tracking_link_days" (
	"link_id" uuid,
	"day" date,
	"visitors" integer DEFAULT 0 NOT NULL,
	"carts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "tracking_link_days_pkey" PRIMARY KEY("link_id","day"),
	CONSTRAINT "tracking_link_days_counted" CHECK ("visitors" >= 0 and "carts" >= 0 and "visitors" + "carts" > 0)
);
--> statement-breakpoint
CREATE TABLE "tracking_links" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"name" text NOT NULL,
	"slug" text NOT NULL CONSTRAINT "tracking_links_slug_taken" UNIQUE,
	"target" text NOT NULL,
	"promotion_id" uuid,
	"days" integer NOT NULL,
	"created_on" date NOT NULL,
	CONSTRAINT "tracking_links_days" CHECK ("days" between 1 and 365)
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "tracking_link_id" uuid;--> statement-breakpoint
CREATE INDEX "orders_tracking_link_id_index" ON "orders" ("tracking_link_id");--> statement-breakpoint
CREATE INDEX "tracking_links_promotion_id_index" ON "tracking_links" ("promotion_id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_tracking_link_id_tracking_links_id_fkey" FOREIGN KEY ("tracking_link_id") REFERENCES "tracking_links"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "tracking_link_days" ADD CONSTRAINT "tracking_link_days_link_id_tracking_links_id_fkey" FOREIGN KEY ("link_id") REFERENCES "tracking_links"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tracking_links" ADD CONSTRAINT "tracking_links_promotion_id_promotions_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "tracking_links" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "tracking_link_days" FOR EACH STATEMENT EXECUTE FUNCTION note_change();