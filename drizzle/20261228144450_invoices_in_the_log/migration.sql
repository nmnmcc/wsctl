-- What an entry of the log lists is a list, which every language writes in its own way.
UPDATE "activities"
SET "activity" = jsonb_set("activity", '{invoices}', to_jsonb(string_to_array("activity" ->> 'invoices', ', ')))
WHERE "activity" ->> '_tag' IN ('InvoicesGathered', 'PaymentLinkMade', 'PaymentLinkWithdrawn', 'PaymentReminded');--> statement-breakpoint
UPDATE "activities"
SET "activity" = jsonb_set("activity", '{names}', to_jsonb(string_to_array("activity" ->> 'names', ', ')))
WHERE "activity" ->> '_tag' IN ('UnenteredHidden', 'UnenteredShown');
