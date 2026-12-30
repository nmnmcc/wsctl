-- What a store asks for is sealed as a whole, which no statement can do. So each is entered anew. One in which files still lie
-- keeps this from running, as nobody would find them any more: they are moved back to the machine before.
UPDATE "backup_plan" SET "store_id" = NULL;--> statement-breakpoint
DELETE FROM "file_homes";--> statement-breakpoint
DELETE FROM "stores";--> statement-breakpoint
CREATE TABLE "file_services" (
	"name" text PRIMARY KEY,
	"plugin" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "service" text NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "settings" bytea NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" DROP COLUMN "endpoint";--> statement-breakpoint
ALTER TABLE "stores" DROP COLUMN "region";--> statement-breakpoint
ALTER TABLE "stores" DROP COLUMN "bucket";--> statement-breakpoint
ALTER TABLE "stores" DROP COLUMN "prefix";--> statement-breakpoint
ALTER TABLE "stores" DROP COLUMN "path_style";--> statement-breakpoint
ALTER TABLE "stores" DROP COLUMN "access_key";--> statement-breakpoint
ALTER TABLE "stores" DROP COLUMN "secret_key";--> statement-breakpoint
CREATE INDEX "stores_service_index" ON "stores" ("service");--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_service_file_services_name_fkey" FOREIGN KEY ("service") REFERENCES "file_services"("name");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "file_services" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
