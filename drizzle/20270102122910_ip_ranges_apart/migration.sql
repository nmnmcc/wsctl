ALTER TABLE "ip_ranges" ADD COLUMN "lowest" inet;--> statement-breakpoint
ALTER TABLE "ip_ranges" ADD COLUMN "highest" inet;--> statement-breakpoint
-- A network of one or two addresses has none to spare, and one of IPv6 only its first, which is that of its routers.
UPDATE "ip_ranges" SET
  "lowest" = coalesce("first", host("network")::inet + CASE WHEN masklen("network") >= CASE family("network") WHEN 4 THEN 31 ELSE 127 END THEN 0 ELSE 1 END),
  "highest" = coalesce("last", host(broadcast("network"))::inet - CASE WHEN family("network") = 6 OR masklen("network") >= 31 THEN 0 ELSE 1 END);--> statement-breakpoint
ALTER TABLE "ip_ranges" ALTER COLUMN "lowest" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ip_ranges" ALTER COLUMN "highest" SET NOT NULL;--> statement-breakpoint
CREATE TYPE "ip_span" AS RANGE (subtype = inet);--> statement-breakpoint
ALTER TABLE "ip_ranges" ADD CONSTRAINT "ip_ranges_apart" EXCLUDE USING gist (ip_span("lowest", "highest", '[]') WITH &&);
