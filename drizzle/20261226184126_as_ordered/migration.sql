ALTER TABLE "domains" ADD COLUMN "ordered_years" integer;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD COLUMN "about" jsonb;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "ordered" jsonb;--> statement-breakpoint
ALTER TABLE "upgrades" ADD COLUMN "about" jsonb;--> statement-breakpoint
-- What a service is called now, or was with another product.
CREATE FUNCTION named_now(service uuid, product uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('productId', p.id, 'product', coalesce(p.name, s.custom -> 'name'),
        'quantity', s.quantity, 'domain', s.domain)
    FROM services s LEFT JOIN products p ON p.id = coalesce(named_now.product, s.product_id)
    WHERE s.id = named_now.service
$$;
--> statement-breakpoint
-- What was ordered before is not known any more where it has changed since.
ALTER TABLE domains DISABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE services DISABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE upgrades DISABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE invoice_items DISABLE TRIGGER USER;--> statement-breakpoint
UPDATE domains SET ordered_years = years WHERE order_id IS NOT NULL;--> statement-breakpoint
UPDATE services SET ordered = named_now(id, NULL) || jsonb_build_object('cycle', cycle)
    WHERE order_id IS NOT NULL;--> statement-breakpoint
UPDATE upgrades SET about = named_now(service_id, previous_product_id);--> statement-breakpoint
UPDATE invoice_items i SET about = named_now(
        coalesce(i.service_id, (SELECT service_id FROM upgrades WHERE id = i.upgrade_id), (SELECT service_id FROM meters WHERE id = i.meter_id)),
        coalesce((SELECT previous_product_id FROM upgrades WHERE id = i.upgrade_id), (SELECT product_id FROM meters WHERE id = i.meter_id)))
    WHERE num_nonnulls(i.service_id, i.upgrade_id, i.meter_id) > 0;--> statement-breakpoint
ALTER TABLE domains ENABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE services ENABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE upgrades ENABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE invoice_items ENABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE "upgrades" ALTER COLUMN "about" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_ordered" CHECK ("order_id" is null or "ordered_years" is not null);--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_about" CHECK (num_nonnulls("service_id", "upgrade_id", "meter_id") = 0 or "about" is not null);--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_ordered" CHECK ("order_id" is null or "ordered" is not null);--> statement-breakpoint
-- A line is told as what it billed, so what that was is noted with it, whoever writes it.
CREATE FUNCTION note_about() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.about := named_now(
        coalesce(NEW.service_id, (SELECT service_id FROM upgrades WHERE id = NEW.upgrade_id), (SELECT service_id FROM meters WHERE id = NEW.meter_id)),
        (SELECT product_id FROM meters WHERE id = NEW.meter_id));
    RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER note_about BEFORE INSERT ON invoice_items FOR EACH ROW
    WHEN (NEW.about IS NULL AND num_nonnulls(NEW.service_id, NEW.upgrade_id, NEW.meter_id) > 0)
    EXECUTE FUNCTION note_about();
