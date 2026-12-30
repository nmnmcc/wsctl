ALTER TABLE invoices DISABLE TRIGGER USER;
--> statement-breakpoint
-- No service was asked for the rates of invoices that are there already.
UPDATE invoices SET taxes = taxes || '{"asked": false}';
--> statement-breakpoint
ALTER TABLE invoices ENABLE TRIGGER USER;
