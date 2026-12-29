ALTER TABLE "domains" ADD COLUMN "hosting_id" uuid;--> statement-breakpoint
ALTER TABLE "domains" DROP COLUMN "awaits_hosting";--> statement-breakpoint
ALTER TABLE "domains" ALTER COLUMN "arrival" SET DEFAULT '{"nameservers":null,"hasNewRegistrant":false,"isLocked":null}';--> statement-breakpoint
UPDATE "domains" SET "arrival" = DEFAULT;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_hosting_id_services_id_fkey" FOREIGN KEY ("hosting_id") REFERENCES "services"("id") ON DELETE SET NULL;