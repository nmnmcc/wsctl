ALTER TABLE "invoices" ADD COLUMN "pay_method_id" uuid;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "pay_method_id" uuid;--> statement-breakpoint
CREATE INDEX "invoices_pay_method_id_index" ON "invoices" ("pay_method_id");--> statement-breakpoint
CREATE INDEX "services_pay_method_id_index" ON "services" ("pay_method_id");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_pay_method_id_pay_methods_id_fkey" FOREIGN KEY ("pay_method_id") REFERENCES "pay_methods"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_pay_method_id_pay_methods_id_fkey" FOREIGN KEY ("pay_method_id") REFERENCES "pay_methods"("id") ON DELETE SET NULL;