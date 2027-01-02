ALTER TABLE "orders" ADD COLUMN "withdrawn_at" timestamptz;--> statement-breakpoint
-- The log knows when it was, unless it is of a plan that was given up or of a contract that somebody withdrew from.
UPDATE "orders" SET "withdrawn_at" = coalesce(
  (SELECT max("activities"."created_at") FROM "activities"
    WHERE "activity"->>'orderId' = "orders"."id"::text AND "activity"->>'_tag' IN ('OrderCancelled', 'OrderMarkedFraud')),
  "accepted_at", "created_at"
) WHERE "status" IN ('cancelled', 'fraud');--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_withdrawn" CHECK (("status" in ('cancelled', 'fraud')) = ("withdrawn_at" is not null));
