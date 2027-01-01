ALTER TYPE "token_purpose" ADD VALUE 'second_step' BEFORE 'phone';--> statement-breakpoint
ALTER TYPE "sign_in_way" ADD VALUE 'second_step' BEFORE 'recovery_code';--> statement-breakpoint
CREATE TABLE "second_steps" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"admin_id" uuid,
	"user_id" uuid,
	"service" text NOT NULL,
	"name" text NOT NULL,
	"holder" text NOT NULL,
	"created_at" timestamptz DEFAULT now() NOT NULL,
	"last_used_at" timestamptz,
	CONSTRAINT "second_steps_admin" UNIQUE("admin_id","service","holder"),
	CONSTRAINT "second_steps_user" UNIQUE("user_id","service","holder"),
	CONSTRAINT "second_steps_subject" CHECK (num_nonnulls("admin_id", "user_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "step_services" (
	"name" text PRIMARY KEY,
	"plugin" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "second_steps_service_index" ON "second_steps" ("service");--> statement-breakpoint
ALTER TABLE "second_steps" ADD CONSTRAINT "second_steps_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "second_steps" ADD CONSTRAINT "second_steps_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "second_steps" ADD CONSTRAINT "second_steps_service_step_services_name_fkey" FOREIGN KEY ("service") REFERENCES "step_services"("name");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "second_steps" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "step_services" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
