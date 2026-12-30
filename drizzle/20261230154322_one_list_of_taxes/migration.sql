CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON tax_classes FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
-- What a document charges in taxes. The totals of a document are checked with it, so that they are always those of its taxes.
CREATE FUNCTION taxes_of(charges jsonb) RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT coalesce(sum((charge ->> 'amount')::bigint), 0)::bigint FROM jsonb_array_elements(charges) AS charge
$$;
--> statement-breakpoint
-- A document of the past keeps its taxes, now as a list. What each was charged on follows from the lines. All that was
-- taxed is in the first one, which has a rate if either has, and no name if nothing was charged.
CREATE FUNCTION charges_of(inv invoices, taxed numeric, one bigint, two bigint) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
            'level', place, 'name', name, 'rate', rate, 'base', base::bigint, 'amount', amount) ORDER BY place), '[]')
    FROM (SELECT name, rate, base, amount, row_number() OVER (ORDER BY rate > 0 DESC, level) AS place
        FROM (SELECT greatest(0, taxed - CASE WHEN inv.tax_inclusive THEN one + two ELSE 0 END) AS net) AS what,
            LATERAL (VALUES (1, inv.tax1_name, inv.tax1_rate, net, one),
                (2, inv.tax2_name, inv.tax2_rate, net + CASE WHEN inv.tax_compound THEN one ELSE 0 END, two))
                AS tax (level, name, rate, base, amount)
        WHERE net > 0 OR one + two > 0) AS charge
    WHERE place = 1 OR rate > 0 OR name <> '{}'
$$;
--> statement-breakpoint
ALTER TABLE invoices DISABLE TRIGGER USER;
--> statement-breakpoint
ALTER TABLE corrections DISABLE TRIGGER USER;
--> statement-breakpoint
UPDATE invoices SET
    taxes = jsonb_build_object(
        'tax1', jsonb_build_object('name', tax1_name, 'rate', tax1_rate),
        'tax2', jsonb_build_object('name', tax2_name, 'rate', tax2_rate),
        'classes', '[]'::jsonb),
    charges = charges_of(invoices, (SELECT coalesce(sum(amount) FILTER (WHERE taxable), 0) FROM invoice_items
        WHERE invoice_id = invoices.id AND correction_id IS NULL), tax1, tax2);
--> statement-breakpoint
UPDATE corrections SET charges = charges_of(invoices, CASE corrections.kind
        WHEN 'debit_note' THEN (SELECT coalesce(sum(amount) FILTER (WHERE taxable), 0) FROM invoice_items
            WHERE correction_id = corrections.id)
        ELSE (SELECT coalesce(sum(credited_items.amount) FILTER (WHERE taxable), 0) FROM credited_items
            JOIN invoice_items ON invoice_items.id = item_id WHERE credited_items.correction_id = corrections.id) END,
        corrections.tax1, corrections.tax2)
    FROM invoices WHERE invoices.id = corrections.invoice_id;
--> statement-breakpoint
-- The lines of an e-invoice say the code of what they are for, if it has one. Those of the past have none.
UPDATE invoices SET electronic = jsonb_set(electronic, '{lines}', (SELECT coalesce(jsonb_agg(line || '{"code": ""}' ORDER BY place), '[]')
    FROM jsonb_array_elements(electronic -> 'lines') WITH ORDINALITY AS each (line, place))) WHERE electronic IS NOT NULL;
--> statement-breakpoint
UPDATE corrections SET electronic = jsonb_set(electronic, '{lines}', (SELECT coalesce(jsonb_agg(line || '{"code": ""}' ORDER BY place), '[]')
    FROM jsonb_array_elements(electronic -> 'lines') WITH ORDINALITY AS each (line, place))) WHERE electronic IS NOT NULL;
--> statement-breakpoint
-- Who sells and who buys are named with their state. Of the past, nobody knows more than the address says.
UPDATE invoices SET seller = seller || '{"area": ""}', buyer = buyer || '{"area": ""}';
--> statement-breakpoint
UPDATE services SET custom = custom || '{"taxClassId": null}' WHERE custom IS NOT NULL;
--> statement-breakpoint
ALTER TABLE invoices ENABLE TRIGGER USER;
--> statement-breakpoint
ALTER TABLE corrections ENABLE TRIGGER USER;
--> statement-breakpoint
DROP FUNCTION charges_of;
