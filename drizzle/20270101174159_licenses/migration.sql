CREATE TABLE "license_places" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"service_id" uuid NOT NULL,
	"domain" text NOT NULL,
	"address" text NOT NULL,
	"directory" text NOT NULL,
	"bound_at" timestamptz NOT NULL,
	"released_at" timestamptz,
	"is_own_release" boolean DEFAULT false NOT NULL,
	CONSTRAINT "license_places_released" CHECK ("released_at" is not null or not "is_own_release")
);
--> statement-breakpoint
CREATE TABLE "license_uses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"service_id" uuid NOT NULL,
	"day" date NOT NULL,
	"domain" text NOT NULL,
	"address" text NOT NULL,
	"directory" text NOT NULL,
	"version" text NOT NULL,
	"answer" text NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"last_at" timestamptz NOT NULL,
	CONSTRAINT "license_uses_counted" UNIQUE("service_id","day","domain","address","directory","version","answer")
);
--> statement-breakpoint
CREATE TABLE "licenses" (
	"service_id" uuid PRIMARY KEY,
	"key" text NOT NULL CONSTRAINT "licenses_key_taken" UNIQUE
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "license" jsonb;--> statement-breakpoint
ALTER TABLE "signing_keys" ADD COLUMN "signs" text DEFAULT 'people' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "license_places_one" ON "license_places" ("service_id") WHERE "released_at" is null;--> statement-breakpoint
CREATE INDEX "license_places_service_id_index" ON "license_places" ("service_id");--> statement-breakpoint
CREATE INDEX "license_uses_service_id_last_at_index" ON "license_uses" ("service_id","last_at");--> statement-breakpoint
CREATE INDEX "license_uses_last_at_index" ON "license_uses" ("last_at");--> statement-breakpoint
CREATE INDEX "licenses_searchable" ON "licenses" USING gin (folded(coalesce("key", '')) gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "signing_keys_licenses" ON "signing_keys" ("signs") WHERE "signs" = 'licenses';--> statement-breakpoint
ALTER TABLE "license_places" ADD CONSTRAINT "license_places_service_id_licenses_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "licenses"("service_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "license_uses" ADD CONSTRAINT "license_uses_service_id_licenses_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "licenses"("service_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_license" CHECK ("license" is null or "needs_nothing");
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "licenses" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "license_places" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "license_uses" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
