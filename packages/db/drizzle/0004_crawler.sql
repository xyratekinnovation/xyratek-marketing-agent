ALTER TABLE "companies" ADD COLUMN "crawled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "crawl_status" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "crawl_note" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "crawl_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "signals" ADD COLUMN "origin" text DEFAULT 'research' NOT NULL;--> statement-breakpoint
CREATE INDEX "companies_crawl_due" ON "companies" USING btree ("workspace_id","crawled_at");--> statement-breakpoint
-- Signals that came with the sample data are marked as such, so the crawler never mistakes them for its own.
UPDATE "signals" SET "origin" = 'sample' WHERE "company_id" IN (SELECT "id" FROM "companies" WHERE "source" = 'sample');
