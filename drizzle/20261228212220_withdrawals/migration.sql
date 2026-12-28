CREATE TYPE "withdrawable" AS ENUM('throughout', 'until_done', 'never');--> statement-breakpoint
ALTER TYPE "daily_task" ADD VALUE 'begin' BEFORE 'remind_kept';--> statement-breakpoint
ALTER TYPE "end_cause" ADD VALUE 'contract_withdrawn';--> statement-breakpoint
CREATE TABLE "contract_refunds" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"withdrawal_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"left_before" bigint,
	"done_at" timestamptz,
	CONSTRAINT "contract_refunds_amount" CHECK ("amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "contract_withdrawals" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"customer_id" uuid NOT NULL,
	"order_id" uuid,
	"said" jsonb NOT NULL,
	"informed_on" date NOT NULL,
	"refund" bigint NOT NULL,
	"transfer" bigint NOT NULL,
	"made_by" "actor_kind" NOT NULL,
	"created_at" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "contract_withdrawals_refund" CHECK ("transfer" between 0 and "refund")
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "withdrawable" "withdrawable" DEFAULT 'throughout'::"withdrawable" NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "withdrawal" jsonb;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "begun_on" date;--> statement-breakpoint
ALTER TABLE "upgrades" ADD COLUMN "former_due" date;--> statement-breakpoint
ALTER TABLE "upgrades" ADD COLUMN "former_anchor_day" integer;--> statement-breakpoint
CREATE INDEX "contract_refunds_withdrawal_id_index" ON "contract_refunds" ("withdrawal_id");--> statement-breakpoint
CREATE INDEX "contract_refunds_payment_id_index" ON "contract_refunds" ("payment_id");--> statement-breakpoint
CREATE INDEX "contract_refunds_invoice_id_index" ON "contract_refunds" ("invoice_id");--> statement-breakpoint
CREATE INDEX "contract_withdrawals_customer_id_index" ON "contract_withdrawals" ("customer_id");--> statement-breakpoint
CREATE INDEX "contract_withdrawals_order_id_index" ON "contract_withdrawals" ("order_id");--> statement-breakpoint
CREATE INDEX "orders_held_back" ON "orders" ("accepted_at") WHERE "withdrawal" ->> 'begins' = 'later';--> statement-breakpoint
ALTER TABLE "contract_refunds" ADD CONSTRAINT "contract_refunds_withdrawal_id_contract_withdrawals_id_fkey" FOREIGN KEY ("withdrawal_id") REFERENCES "contract_withdrawals"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "contract_refunds" ADD CONSTRAINT "contract_refunds_payment_id_transactions_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "transactions"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "contract_refunds" ADD CONSTRAINT "contract_refunds_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "contract_withdrawals" ADD CONSTRAINT "contract_withdrawals_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id");--> statement-breakpoint
ALTER TABLE "contract_withdrawals" ADD CONSTRAINT "contract_withdrawals_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL;