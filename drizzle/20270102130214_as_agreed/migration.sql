ALTER TABLE "domains" ADD COLUMN "ordered_amount" bigint;--> statement-breakpoint
-- What was agreed before is not known any more where it has changed since.
ALTER TABLE domains DISABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE services DISABLE TRIGGER USER;--> statement-breakpoint
UPDATE domains SET ordered_amount = recurring_amount WHERE ordered_years IS NOT NULL;--> statement-breakpoint
UPDATE services SET ordered = ordered || jsonb_build_object('choices', choices, 'recurringAmount', recurring_amount)
    WHERE ordered IS NOT NULL;--> statement-breakpoint
ALTER TABLE domains ENABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE services ENABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE "domains" DROP CONSTRAINT "domains_ordered", ADD CONSTRAINT "domains_ordered" CHECK ("order_id" is null or num_nonnulls("ordered_years", "ordered_amount") = 2);
