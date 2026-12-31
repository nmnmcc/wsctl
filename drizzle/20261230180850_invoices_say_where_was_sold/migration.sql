ALTER TABLE invoices DISABLE TRIGGER USER;
--> statement-breakpoint
-- No service knew the rates of invoices that are there already.
UPDATE invoices SET taxes = taxes || '{"place": null}';
--> statement-breakpoint
ALTER TABLE invoices ENABLE TRIGGER USER;
