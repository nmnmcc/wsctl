ALTER TABLE "tax_rules" ADD COLUMN "asked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "local_rates" jsonb;--> statement-breakpoint
ALTER TABLE "tax_rules" ADD CONSTRAINT "tax_rules_asked" CHECK (not "asked" or ("country" is not null and "level" = 1 and "follows" is null and not "divided"));--> statement-breakpoint
ALTER TABLE "customers" DROP CONSTRAINT "customers_erased", ADD CONSTRAINT "customers_erased" CHECK (("status" = 'erased') = ("owner_id" is null) and ("status" = 'erased') = ("email" is null)
        and ("status" = 'erased') = ("name" = '')
        and ("status" <> 'erased' or "company" = '' and "address" is null and "closing" is null
          and "phone" is null and "tax_id" = '' and "confirmed_tax_id" is null and "local_rates" is null and "time_zone" is null
          and "payer_id" is null and "gateway" is null and "marketing" = 'none' and "news_on" is null and "last_login_at" is null
          and "receiving" ->> 'leitwegId' is null and "receiving" ->> 'reference' = ''
          and "receiving" ->> 'peppolId' is null));