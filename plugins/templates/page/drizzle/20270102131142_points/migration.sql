CREATE SCHEMA "acme";
--> statement-breakpoint
CREATE TABLE "acme"."points" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"customer" uuid NOT NULL,
	"sum" integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX "points_customer_index" ON "acme"."points" ("customer");--> statement-breakpoint
ALTER TABLE "acme"."points" ADD CONSTRAINT "points_customer_customers_id_fkey" FOREIGN KEY ("customer") REFERENCES "customers"("id");