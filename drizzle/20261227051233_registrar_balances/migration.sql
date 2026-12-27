CREATE TABLE "registrar_balances" (
	"registrar" text PRIMARY KEY,
	"balance" jsonb NOT NULL,
	"read_at" timestamptz NOT NULL
);
--> statement-breakpoint
ALTER TABLE "registrar_balances" ADD CONSTRAINT "registrar_balances_registrar_registrars_name_fkey" FOREIGN KEY ("registrar") REFERENCES "registrars"("name");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "registrar_balances" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
