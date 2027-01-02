ALTER TABLE invoices DISABLE TRIGGER USER;
--> statement-breakpoint
-- Nobody can say any more which rule the invoices that are there already had their tax from.
UPDATE invoices SET taxes = taxes || '{"taxedIn": null}';
--> statement-breakpoint
ALTER TABLE invoices ENABLE TRIGGER USER;
