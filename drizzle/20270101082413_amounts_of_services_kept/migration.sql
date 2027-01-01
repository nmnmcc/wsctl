ALTER TABLE "corrections" ADD COLUMN "assessed" jsonb;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD COLUMN "tax" bigint;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "assessed" jsonb;--> statement-breakpoint
ALTER TABLE "daily_entries" ALTER COLUMN "task" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "daily_results" ALTER COLUMN "task" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "postponements" ALTER COLUMN "task" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "daily_task";--> statement-breakpoint
CREATE TYPE "daily_task" AS ENUM('tax_rates', 'exchange_rates', 'costs', 'debits', 'settlements', 'reprice', 'price_change', 'change_plan', 'merge', 'meter', 'invoice', 'lapse', 'charge', 'tell_charge', 'warn_card', 'forget_card', 'remind', 'remind_quote', 'late_fee', 'give_up', 'remind_last_day', 'end', 'last_day', 'begin', 'remind_kept', 'delete_kept', 'resume', 'suspend', 'announce_deletion', 'terminate', 'withdraw', 'expire', 'extra_end', 'notice', 'renew', 'findings', 'look', 'free_names', 'rest', 'tax_ids', 'usage', 'compare', 'test', 'check_files', 'test_mails', 'place_networks', 'announce_work', 'follow_up', 'affiliate_month', 'statement', 'figures', 'delete', 'close', 'erase', 'sweep', 'move', 'backup');--> statement-breakpoint
ALTER TABLE "daily_entries" ALTER COLUMN "task" SET DATA TYPE "daily_task" USING "task"::"daily_task";--> statement-breakpoint
ALTER TABLE "daily_results" ALTER COLUMN "task" SET DATA TYPE "daily_task" USING "task"::"daily_task";--> statement-breakpoint
ALTER TABLE "postponements" ALTER COLUMN "task" SET DATA TYPE "daily_task" USING "task"::"daily_task";--> statement-breakpoint
ALTER TABLE "customers" DROP COLUMN "local_rates";--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_tax" CHECK ("tax" is null or "taxable");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_assessed" CHECK ("assessed" is not null or said_of("charges") is null);--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_erased" CHECK (("status" = 'erased') = ("owner_id" is null) and ("status" = 'erased') = ("email" is null)
        and ("status" = 'erased') = ("name" = '')
        and ("status" <> 'erased' or "company" = '' and "address" is null and "closing" is null
          and "phone" is null and "tax_id" = '' and "confirmed_tax_id" is null and "time_zone" is null
          and "payer_id" is null and "gateway" is null and "marketing" = 'none' and "news_on" is null and "last_login_at" is null
          and "receiving" ->> 'leitwegId' is null and "receiving" ->> 'reference' = ''
          and "receiving" ->> 'peppolId' is null and "receiving" ->> 'systemAddress' = ''));