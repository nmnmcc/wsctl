ALTER TABLE "invoices" DROP COLUMN "tax1";--> statement-breakpoint
ALTER TABLE "invoices" DROP COLUMN "tax2";--> statement-breakpoint
ALTER TABLE "invoices" DROP COLUMN "tax1_name";--> statement-breakpoint
ALTER TABLE "invoices" DROP COLUMN "tax2_name";--> statement-breakpoint
ALTER TABLE "invoices" DROP COLUMN "tax1_rate";--> statement-breakpoint
ALTER TABLE "invoices" DROP COLUMN "tax2_rate";--> statement-breakpoint
ALTER TABLE "corrections" DROP COLUMN "tax1";--> statement-breakpoint
ALTER TABLE "corrections" DROP COLUMN "tax2";--> statement-breakpoint
ALTER TABLE "corrections" ALTER COLUMN "charges" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "taxes" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "charges" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_total" CHECK ("total" >= 0 and "total" = "subtotal" + taxes_of("charges"));--> statement-breakpoint
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_total" CHECK ("total" >= 0 and "total" = "subtotal" + taxes_of("charges"));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_reverse_charge" CHECK (not "reverse_charge" or (taxes_of("charges") = 0 and not jsonb_path_exists("taxes", '$.**.rate ? (@ > 0)')));