-- What a document charges without a rate is what a service has said of its lines, to the cent, and what is given back of
-- it is never more. So no tax gets in that neither follows from the rates of the rules nor was said.
CREATE OR REPLACE FUNCTION check_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    inv    invoices;
    held   bigint;
    lines  bigint;
    funds  bigint;
    billed bigint;
    others bigint;
    said   bigint;
BEGIN
    IF TG_TABLE_NAME = 'invoices' THEN
        SELECT * INTO inv FROM invoices WHERE id = NEW.id;
    ELSIF TG_OP = 'DELETE' THEN
        SELECT * INTO inv FROM invoices WHERE id = OLD.invoice_id;
    ELSE
        SELECT * INTO inv FROM invoices WHERE id = NEW.invoice_id;
    END IF;
    IF inv.id IS NULL THEN
        RETURN NULL;
    END IF;
    held := inv.paid + inv.credit;
    SELECT coalesce(sum(amount) FILTER (WHERE correction_id IS NULL), 0),
            coalesce(sum(amount - credited) FILTER (WHERE kind = 'funds'), 0),
            count(*) FILTER (WHERE standing = 'billed'),
            count(*) FILTER (WHERE standing <> 'billed' AND credited <> amount),
            coalesce(sum(tax) FILTER (WHERE correction_id IS NULL), 0)
        INTO lines, funds, billed, others, said FROM invoice_items WHERE invoice_id = inv.id;
    IF lines <> (CASE WHEN inv.tax_inclusive THEN inv.total ELSE inv.subtotal END) THEN
        PERFORM violates('invoices_lines', format('the totals of invoice %s are not those of its lines', inv.id));
    END IF;
    IF said <> coalesce(said_of(inv.charges), 0) THEN
        PERFORM violates('invoices_said', format('the taxes of invoice %s are not those that were said of its lines', inv.id));
    END IF;
    IF NOT (CASE inv.status
            WHEN 'unpaid' THEN held < inv.payable
            WHEN 'paid' THEN held = inv.payable - funds
            ELSE held = 0 END) THEN
        PERFORM violates('invoices_held', format('invoice %s is %s and holds %s of %s', inv.id, inv.status, held, inv.payable));
    END IF;
    IF inv.status IN ('cancelled', 'refunded') AND billed > 0
            OR inv.past IS DISTINCT FROM 'settled'
                AND (inv.status IN ('cancelled', 'refunded') AND inv.is_final AND inv.payable <> 0 OR inv.is_final AND others > 0) THEN
        PERFORM violates('invoices_withdrawn', format('what was withdrawn of invoice %s is not taken back', inv.id));
    END IF;
    RETURN NULL;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_correction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    lines bigint;
    said  bigint;
BEGIN
    IF NEW.kind = 'credit_note' THEN
        SELECT sum(amount) INTO lines FROM credited_items WHERE correction_id = NEW.id;
        SELECT coalesce(said_of(charges), 0) + coalesce((SELECT sum(CASE kind WHEN 'debit_note' THEN 1 ELSE -1 END * said_of(charges))
            FROM corrections WHERE invoice_id = NEW.invoice_id), 0) INTO said FROM invoices WHERE id = NEW.invoice_id;
        IF said < 0 THEN
            PERFORM violates('corrections_said', format('correction %s takes back more taxes than were said', NEW.number));
        END IF;
    ELSE
        SELECT sum(amount), coalesce(sum(tax), 0) INTO lines, said FROM invoice_items
            WHERE correction_id = NEW.id AND invoice_id = NEW.invoice_id;
        IF said <> coalesce(said_of(NEW.charges), 0) OR NEW.assessed IS NULL AND said_of(NEW.charges) IS NOT NULL THEN
            PERFORM violates('corrections_said', format('the taxes of correction %s are not those that were said of its lines', NEW.number));
        END IF;
    END IF;
    IF lines IS DISTINCT FROM (SELECT CASE WHEN tax_inclusive THEN NEW.total ELSE NEW.subtotal END FROM invoices WHERE id = NEW.invoice_id) THEN
        PERFORM violates('corrections_lines', format('the totals of correction %s are not those of its lines', NEW.number));
    END IF;
    RETURN NULL;
END $$;
