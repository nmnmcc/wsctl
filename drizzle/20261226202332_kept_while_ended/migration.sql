DROP INDEX "services_address_taken";--> statement-breakpoint
CREATE UNIQUE INDEX "services_address_taken" ON "services" ("domain") WHERE "is_temporary_domain" and ("status" not in ('cancelled', 'terminated') or "kept_until" is not null);--> statement-breakpoint
-- What was written of its end stands at no service that goes on.
ALTER TABLE services DISABLE TRIGGER USER;--> statement-breakpoint
UPDATE services SET terminated_on = NULL, kept_until = NULL WHERE status NOT IN ('terminated', 'cancelled', 'fraud');--> statement-breakpoint
ALTER TABLE services ENABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_ended" CHECK ("status" in ('terminated', 'cancelled', 'fraud') or num_nonnulls("terminated_on", "kept_until") = 0);--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_kept" CHECK ("kept_until" is null or "terminated_on" is not null);--> statement-breakpoint
-- An account that is kept is still that of one customer, until it is deleted.
ALTER TABLE services DROP CONSTRAINT services_account_taken;
--> statement-breakpoint
ALTER TABLE services ADD CONSTRAINT services_account_taken
    EXCLUDE USING gist (server_id WITH =, username WITH =, customer_id WITH <>)
    WHERE (username <> '' AND (status NOT IN ('terminated', 'cancelled', 'fraud') OR kept_until IS NOT NULL))
    DEFERRABLE INITIALLY IMMEDIATE;
--> statement-breakpoint
-- What is kept of a website is only found by the record of its service.
CREATE OR REPLACE FUNCTION keep_record() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    named boolean;
BEGIN
    IF is_erased(OLD.customer_id) THEN
        RETURN OLD;
    END IF;
    IF TG_TABLE_NAME = 'services' THEN
        IF OLD.kept_until IS NOT NULL THEN
            PERFORM violates('account_has_data', 'the account of the service is still at its panel');
        END IF;
        SELECT EXISTS (SELECT FROM invoice_items i JOIN invoices v ON v.id = i.invoice_id
            WHERE v.status IN ('draft', 'unpaid', 'paid') AND i.standing = 'billed'
                AND (i.service_id = OLD.id OR i.upgrade_id IN (SELECT id FROM upgrades WHERE service_id = OLD.id)
                    OR i.meter_id IN (SELECT id FROM meters WHERE service_id = OLD.id)))
            OR EXISTS (SELECT FROM meters m WHERE m.service_id = OLD.id AND m.amount > 0
                AND NOT EXISTS (SELECT FROM invoice_items i WHERE i.meter_id = m.id AND i.standing <> 'withdrawn'))
            INTO named;
    ELSE
        SELECT EXISTS (SELECT FROM invoice_items i JOIN invoices v ON v.id = i.invoice_id
            WHERE v.status IN ('draft', 'unpaid', 'paid') AND i.standing = 'billed'
                AND (i.domain_id = OLD.id OR i.domain_extra_id IN (SELECT id FROM domain_extras WHERE domain_id = OLD.id)))
            INTO named;
    END IF;
    IF named OR OLD.status::text NOT IN ('terminated', 'cancelled', 'expired', 'transferred_away', 'fraud') THEN
        PERFORM violates('record_needed', 'the record has not ended, or an invoice names it or will');
    END IF;
    RETURN OLD;
END $$;
