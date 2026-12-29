-- What a deposit has left of the price of a service names that service too.
DROP TRIGGER named ON invoice_items;
--> statement-breakpoint
CREATE TRIGGER named BEFORE INSERT ON invoice_items FOR EACH ROW
    WHEN (NEW.kind::text IN ('service', 'setup', 'rest', 'promo') AND NEW.service_id IS NULL
        OR NEW.kind::text IN ('domain_register', 'domain_transfer', 'domain_renew', 'domain_late') AND NEW.domain_id IS NULL
        OR NEW.kind::text = 'domain_extra' AND NEW.domain_extra_id IS NULL
        OR NEW.kind::text = 'upgrade' AND NEW.upgrade_id IS NULL
        OR NEW.kind::text = 'usage' AND NEW.meter_id IS NULL)
    EXECUTE FUNCTION refuse('invoice_items_named', 'a line names what it is for');
