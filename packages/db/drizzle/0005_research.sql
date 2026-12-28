ALTER TABLE "companies" ADD COLUMN "research_summary" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "researched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "research_status" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "research_model" text;