-- Of these nobody knows how large they are. Those that are still in their mailbox are read there once more.
DELETE FROM taken_mails;--> statement-breakpoint
CREATE TYPE "intake" AS ENUM('begun', 'left', 'filed');--> statement-breakpoint
ALTER TABLE "taken_mails" ADD COLUMN "size" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "taken_mails" ADD COLUMN "intake" "intake" DEFAULT 'begun'::"intake" NOT NULL;--> statement-breakpoint
ALTER TABLE "taken_mails" DROP COLUMN "is_filed";