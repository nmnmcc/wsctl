CREATE TYPE "domain_fact" AS ENUM('expiresOn', 'status', 'nameservers');--> statement-breakpoint
CREATE TYPE "finding_side" AS ENUM('registrar', 'record');--> statement-breakpoint
-- What differs is found again when the registrars are asked next.
DELETE FROM "domain_findings";--> statement-breakpoint
UPDATE "settings" SET "value" = '[]' WHERE "key" = 'followRegistrars' AND "value" = 'false';--> statement-breakpoint
DELETE FROM "settings" WHERE "key" = 'followRegistrars' AND "value" = 'true';--> statement-breakpoint
ALTER TABLE "domain_findings" ADD COLUMN "fact" "domain_fact" NOT NULL;--> statement-breakpoint
ALTER TABLE "domain_findings" ADD COLUMN "difference" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "domain_findings" ADD COLUMN "side" "finding_side";--> statement-breakpoint
ALTER TABLE "domain_findings" ADD COLUMN "decided_at" timestamptz;--> statement-breakpoint
DROP INDEX "domain_findings_one_open";--> statement-breakpoint
ALTER TABLE "domain_findings" DROP COLUMN "recorded";--> statement-breakpoint
ALTER TABLE "domain_findings" DROP COLUMN "found";--> statement-breakpoint
ALTER TABLE "domain_findings" DROP COLUMN "is_taken";--> statement-breakpoint
CREATE UNIQUE INDEX "domain_findings_one_open" ON "domain_findings" ("domain_id","fact") WHERE "side" is null;--> statement-breakpoint
ALTER TABLE "domain_findings" ADD CONSTRAINT "domain_findings_decided" CHECK (("side" is null) = ("decided_at" is null));