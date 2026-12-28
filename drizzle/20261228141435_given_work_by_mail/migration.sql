-- Whoever was given a ticket had a mail with the other mails about tickets. Now that is a choice of its own, and whoever has
-- not made it yet hears of what is given to them.
UPDATE "admins" SET "notices" = '{"assigned": "now"}'::jsonb || "notices";
