-- The description of an e-invoice names the record that it is of, the variant of Peppol that it follows, and the taxes
-- beside the first. Those of the past follow none of a country, and have one tax.
ALTER TABLE invoices DISABLE TRIGGER USER;
--> statement-breakpoint
ALTER TABLE corrections DISABLE TRIGGER USER;
--> statement-breakpoint
ALTER TABLE self_billings DISABLE TRIGGER USER;
--> statement-breakpoint
UPDATE invoices SET electronic = electronic || jsonb_build_object(
    'id', id, 'variant', null, 'exchange', null, 'charges', '[]'::jsonb) WHERE electronic IS NOT NULL;
--> statement-breakpoint
UPDATE corrections SET electronic = electronic || jsonb_build_object(
    'id', id, 'variant', null, 'exchange', null, 'charges', '[]'::jsonb) WHERE electronic IS NOT NULL;
--> statement-breakpoint
UPDATE self_billings SET electronic = electronic || jsonb_build_object(
    'id', payout_id, 'variant', null, 'exchange', null, 'charges', '[]'::jsonb) WHERE electronic IS NOT NULL;
--> statement-breakpoint
ALTER TABLE invoices ENABLE TRIGGER USER;
--> statement-breakpoint
ALTER TABLE corrections ENABLE TRIGGER USER;
--> statement-breakpoint
ALTER TABLE self_billings ENABLE TRIGGER USER;
