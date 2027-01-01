CREATE TYPE "domain_fact" AS ENUM('expiresOn', 'status', 'nameservers');--> statement-breakpoint
CREATE TYPE "finding_side" AS ENUM('registrar', 'record');--> statement-breakpoint
-- What differs is found again when the registrars are asked next.
DELETE FROM "domain_findings";--> statement-breakpoint
-- Records followed their registrar in everything or in nothing, also in the versions of the rules and in what waits.
UPDATE "settings" SET "value" = jsonb_set("value", '{followRegistrars}', CASE "value" -> 'followRegistrars'
  WHEN 'false' THEN '[]' ELSE '["expiresOn", "status", "nameservers"]' END::jsonb)
WHERE "key" = 'settings' AND "value" ? 'followRegistrars';--> statement-breakpoint
UPDATE "setting_versions" SET "value" = jsonb_set("value", '{followRegistrars}', CASE "value" -> 'followRegistrars'
  WHEN 'false' THEN '[]' ELSE '["expiresOn", "status", "nameservers"]' END::jsonb)
WHERE "value" ? 'followRegistrars';--> statement-breakpoint
UPDATE "setting_drafts" SET "value" = CASE "value"
  WHEN 'false' THEN '[]' ELSE '["expiresOn", "status", "nameservers"]' END::jsonb
WHERE "rule" = 'followRegistrars';--> statement-breakpoint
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