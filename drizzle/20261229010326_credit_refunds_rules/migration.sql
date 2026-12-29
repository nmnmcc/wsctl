CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON credit_refunds FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
-- An entry that holds credit for a refund gets its invoice once that is
-- booked. Nothing else of a credit entry changes but the account that it
-- belongs to.
CREATE FUNCTION change_credit_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    moving CONSTANT text[] := CASE WHEN OLD.invoice_id IS NULL
            AND EXISTS (SELECT FROM credit_refunds WHERE entry_id = OLD.id AND outcome IS NULL)
        THEN '{customer_id,invoice_id}' ELSE '{customer_id}' END;
BEGIN
    IF to_jsonb(NEW) - moving IS DISTINCT FROM to_jsonb(OLD) - moving THEN
        PERFORM violates('credit_entries_append_only', 'credit entries are only ever added');
    END IF;
    RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER change ON credit_entries;
--> statement-breakpoint
CREATE TRIGGER change BEFORE UPDATE ON credit_entries FOR EACH ROW EXECUTE FUNCTION change_credit_entry();
--> statement-breakpoint
-- The credit is gone from the customer since it was held, so that only what
-- the invoice holds changes with that.
CREATE FUNCTION post_held_credit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE invoices SET credit = credit - NEW.amount WHERE id = NEW.invoice_id AND customer_id = NEW.customer_id;
    IF NOT FOUND THEN
        PERFORM violates('credit_entries_invoice', 'credit moves only between a customer and the customer''s own invoices');
    END IF;
    RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER post_held AFTER UPDATE OF invoice_id ON credit_entries FOR EACH ROW
    WHEN (OLD.invoice_id IS NULL AND NEW.invoice_id IS NOT NULL) EXECUTE FUNCTION post_held_credit();
