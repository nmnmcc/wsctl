-- Hooks can ask for the country of the customer, for words in the subject of a ticket, and for an amount that is not too large.
UPDATE "hooks" SET "conditions" = '{"countries": [], "words": [], "atMost": null}'::jsonb || "conditions";
