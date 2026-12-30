ALTER TYPE "hand_work" ADD VALUE 'giveBack';--> statement-breakpoint
ALTER TYPE "hand_work" ADD VALUE 'suspend';--> statement-breakpoint
ALTER TYPE "hand_work" ADD VALUE 'unsuspend';--> statement-breakpoint
ALTER TYPE "hand_work" ADD VALUE 'terminate';--> statement-breakpoint
ALTER TYPE "hand_work" ADD VALUE 'change';--> statement-breakpoint
ALTER TABLE "todos" DROP CONSTRAINT "todos_work_of_domain";--> statement-breakpoint
ALTER TABLE "todos" ADD CONSTRAINT "todos_work_of_record" CHECK ("work" is null or coalesce("about" ->> '_tag', '') =
        case when "work"::text in ('suspend', 'unsuspend', 'terminate', 'change') then 'Service' else 'Domain' end);