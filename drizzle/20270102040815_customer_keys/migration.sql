ALTER TABLE "api_keys" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "rights" jsonb;--> statement-breakpoint
ALTER TABLE "api_keys" ALTER COLUMN "admin_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "api_keys" ALTER COLUMN "permissions" DROP NOT NULL;--> statement-breakpoint
CREATE INDEX "api_keys_admin_id_index" ON "api_keys" ("admin_id");--> statement-breakpoint
CREATE INDEX "api_keys_customer_id_index" ON "api_keys" ("customer_id");--> statement-breakpoint
CREATE INDEX "api_keys_user_id_index" ON "api_keys" ("user_id");--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_subject" CHECK (num_nonnulls("admin_id", "customer_id") = 1);--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_of_staff" CHECK (("admin_id" is null) = ("permissions" is null));--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_of_customer" CHECK (num_nonnulls("customer_id", "user_id", "rights") in (0, 3));--> statement-breakpoint
ALTER TABLE "activities" DROP CONSTRAINT "activities_program", ADD CONSTRAINT "activities_program" CHECK ("program" is null or "actor_id" is not null);