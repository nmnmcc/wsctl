ALTER TABLE "customers" ADD COLUMN "charge_day" integer;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "charge_on" date;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_charge_day" CHECK ("charge_day" between 1 and 31);