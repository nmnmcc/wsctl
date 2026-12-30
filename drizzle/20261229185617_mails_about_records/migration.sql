-- What is not known to be about a ticket or a project cannot be kept from whoever does not see that.
DELETE FROM "activities" WHERE "activity" ->> '_tag' = 'MessageSent' AND "customer_id" IS NOT NULL;--> statement-breakpoint
UPDATE "activities" SET "activity" = "activity" || '{"matter": null}' WHERE "activity" ->> '_tag' = 'MessageSent';
