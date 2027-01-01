-- What a service has said of the taxes of a document: those without a rate. Nothing if none was asked.
CREATE FUNCTION said_of(charges jsonb) RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT sum((charge ->> 'amount')::bigint)::bigint FROM jsonb_array_elements(charges) AS charge
        WHERE charge ->> 'rate' IS NULL
$$;
--> statement-breakpoint
-- The taxes of what is written already had the rates of the rules, or those that a service had told then.
ALTER TABLE invoices DISABLE TRIGGER USER;
--> statement-breakpoint
UPDATE invoices SET taxes = taxes || jsonb_build_object('isAsked', false, 'classes',
    (SELECT coalesce(jsonb_agg(class || '{"isAsked": false}' ORDER BY place), '[]')
        FROM jsonb_array_elements(taxes -> 'classes') WITH ORDINALITY AS each (class, place)));
--> statement-breakpoint
ALTER TABLE invoices ENABLE TRIGGER USER;
--> statement-breakpoint
-- Nothing looks for rates every day any more. As a text, for what an update adds to a type cannot be named before it is over.
DELETE FROM daily_results WHERE task::text = 'local_rates';
--> statement-breakpoint
DELETE FROM daily_entries WHERE task::text = 'local_rates';
--> statement-breakpoint
DELETE FROM postponements WHERE task::text = 'local_rates';
