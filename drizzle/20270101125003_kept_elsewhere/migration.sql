ALTER TYPE "import_kind" ADD VALUE 'methods' BEFORE 'services';--> statement-breakpoint
ALTER TYPE "import_kind" ADD VALUE 'mandates' BEFORE 'services';--> statement-breakpoint
ALTER TABLE "mandates" ALTER COLUMN "ip" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "mandates" ALTER COLUMN "agreement" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "mandates" ADD CONSTRAINT "mandates_given_with_words" CHECK (("ip" is null) = ("agreement" is null));