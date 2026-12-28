CREATE TABLE "currency_rates" (
	"currency" text,
	"since" timestamptz,
	"rate" double precision NOT NULL,
	CONSTRAINT "currency_rates_pkey" PRIMARY KEY("currency","since")
);
--> statement-breakpoint
ALTER TABLE "currency_rates" ADD CONSTRAINT "currency_rates_currency_currencies_code_fkey" FOREIGN KEY ("currency") REFERENCES "currencies"("code") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "currency_rates" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
-- Whatever changes a rate, all of them are noted at the same moment. What is changed several times at once is noted as it is in the end.
CREATE FUNCTION remember_rates() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO currency_rates (currency, since, rate) SELECT code, now(), rate FROM currencies
        ON CONFLICT (currency, since) DO UPDATE SET rate = excluded.rate;
    RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER remember AFTER INSERT OR UPDATE OF rate ON "currencies" FOR EACH STATEMENT EXECUTE FUNCTION remember_rates();--> statement-breakpoint
INSERT INTO "currency_rates" ("currency", "since", "rate") SELECT "code", now(), "rate" FROM "currencies";
