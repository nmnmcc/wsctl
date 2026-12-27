CREATE TABLE "article_tickets" (
	"article_id" uuid,
	"ticket_id" uuid,
	CONSTRAINT "article_tickets_pkey" PRIMARY KEY("article_id","ticket_id")
);
--> statement-breakpoint
CREATE INDEX "article_tickets_ticket_id_index" ON "article_tickets" ("ticket_id");--> statement-breakpoint
ALTER TABLE "article_tickets" ADD CONSTRAINT "article_tickets_article_id_articles_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "article_tickets" ADD CONSTRAINT "article_tickets_ticket_id_tickets_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "article_tickets" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
