CREATE TABLE "price_spans" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"product_id" uuid NOT NULL,
	"currency" text NOT NULL,
	"cycle" "cycle" NOT NULL,
	"price" bigint NOT NULL,
	"since" timestamptz NOT NULL,
	"until" timestamptz,
	CONSTRAINT "price_spans_order" CHECK ("until" > "since")
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "reduced_until" date;--> statement-breakpoint
CREATE UNIQUE INDEX "price_spans_product_id_currency_cycle_index" ON "price_spans" ("product_id","currency","cycle") WHERE "until" is null;--> statement-breakpoint
CREATE INDEX "price_spans_product_id_currency_since_index" ON "price_spans" ("product_id","currency","since");--> statement-breakpoint
ALTER TABLE "price_spans" ADD CONSTRAINT "price_spans_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "price_spans" ADD CONSTRAINT "price_spans_currency_currencies_code_fkey" FOREIGN KEY ("currency") REFERENCES "currencies"("code") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "price_spans" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
-- What holds now has held at least from now on, so that the first price that is lower has something before it.
INSERT INTO "price_spans" ("product_id", "currency", "cycle", "price", "since")
    SELECT products.id, prices.currency, prices.cycle, prices.price, now()
    FROM prices JOIN products ON products.id = prices.product_id WHERE products.status IN ('listed', 'unlisted');--> statement-breakpoint
UPDATE "product_versions" SET "value" = '{"reducedUntil":null}'::jsonb || "value";
