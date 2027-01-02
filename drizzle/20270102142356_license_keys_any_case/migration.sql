ALTER TABLE "licenses" DROP CONSTRAINT "licenses_key_taken";--> statement-breakpoint
CREATE UNIQUE INDEX "licenses_key_taken" ON "licenses" (upper("key"));