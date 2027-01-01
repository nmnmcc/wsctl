ALTER TYPE "import_kind" ADD VALUE 'taxes' BEFORE 'products';--> statement-breakpoint
ALTER TYPE "import_kind" ADD VALUE 'categories' BEFORE 'customers';--> statement-breakpoint
ALTER TYPE "import_kind" ADD VALUE 'articles' BEFORE 'customers';--> statement-breakpoint
ALTER TYPE "import_kind" ADD VALUE 'downloads' BEFORE 'customers';--> statement-breakpoint
ALTER TYPE "import_kind" ADD VALUE 'affiliates' BEFORE 'services';--> statement-breakpoint
ALTER TYPE "import_kind" ADD VALUE 'quotes' BEFORE 'tickets';--> statement-breakpoint
ALTER TYPE "import_kind" ADD VALUE 'attachments';--> statement-breakpoint
ALTER TABLE "affiliates" ADD COLUMN "carried" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "renews" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliates" ADD CONSTRAINT "affiliates_carried" CHECK ("carried" >= 0);