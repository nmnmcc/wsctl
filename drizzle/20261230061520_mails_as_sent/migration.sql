ALTER TABLE "email_logs" ADD COLUMN "html" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "email_logs" ALTER COLUMN "html" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "email_logs" ADD COLUMN "head" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "email_logs" ALTER COLUMN "head" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "email_logs" ADD COLUMN "returned_at" timestamptz;--> statement-breakpoint
-- What went out earlier is shown by its text.
UPDATE "email_logs" SET
  "html" = '<pre style="white-space: pre-wrap">' || replace(replace("body", '&', '&amp;'), '<', '&lt;') || '</pre>',
  "head" = jsonb_build_object(
    'from', jsonb_build_object('name', '', 'address', null), 'to', jsonb_build_object('name', null, 'address', "recipient"),
    'copies', '[]'::jsonb, 'replyTo', null, 'id', "mail_id", 'references', '[]'::jsonb, 'files', '[]'::jsonb),
  "returned_at" = CASE WHEN "returned" IS NOT NULL THEN "sent_at" END;--> statement-breakpoint
ALTER TABLE "email_logs" DROP CONSTRAINT "email_logs_returned", ADD CONSTRAINT "email_logs_returned" CHECK (("returned" is null) = ("returned_at" is null) and ("returned" is null or "sent_at" is not null));
