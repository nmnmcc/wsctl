-- A share of what a plugin has added to a cart, or taken off it, names what it is for: one thing, whichever kind that is.
DROP TRIGGER named ON invoice_items;
--> statement-breakpoint
CREATE TRIGGER named BEFORE INSERT ON invoice_items FOR EACH ROW
    WHEN (NEW.kind::text IN ('service', 'setup', 'rest', 'promo') AND NEW.service_id IS NULL
        OR NEW.kind::text IN ('domain_register', 'domain_transfer', 'domain_renew', 'domain_late') AND NEW.domain_id IS NULL
        OR NEW.kind::text = 'domain_extra' AND NEW.domain_extra_id IS NULL
        OR NEW.kind::text = 'adjustment' AND num_nonnulls(NEW.service_id, NEW.domain_id, NEW.domain_extra_id) <> 1
        OR NEW.kind::text = 'upgrade' AND NEW.upgrade_id IS NULL
        OR NEW.kind::text = 'usage' AND NEW.meter_id IS NULL)
    EXECUTE FUNCTION refuse('invoice_items_named', 'a line names what it is for');
