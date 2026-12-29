-- A consent now has a token for each thing that wsctl does with a mailbox, and is sealed as a whole. Whoever a mailbox
-- belongs to gives it once more, which Microsoft needs in any case, as wsctl sends there in another way.
UPDATE mail_accounts SET "grant" = NULL WHERE "grant" IS NOT NULL;
--> statement-breakpoint
DELETE FROM connection_secrets WHERE setting = 'grant';
