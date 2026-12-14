CREATE TYPE "public"."data_class" AS ENUM('public', 'personal');--> statement-breakpoint
CREATE TYPE "public"."model_call_status" AS ENUM('ok', 'error', 'refused');--> statement-breakpoint
CREATE TYPE "public"."model_provider" AS ENUM('anthropic', 'gemini');--> statement-breakpoint
CREATE TABLE "model_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"agent" text,
	"provider" "model_provider" NOT NULL,
	"model" text NOT NULL,
	"data_class" "data_class" NOT NULL,
	"status" "model_call_status" NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"cache_write_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"latency_ms" integer,
	"error" text,
	"trace_id" text,
	"job_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "model_calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "model_calls" ADD CONSTRAINT "model_calls_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "model_calls_workspace_created" ON "model_calls" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "model_calls" AS PERMISSIVE FOR ALL TO "xyratek_app" USING ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
-- Cost records are facts: the app may add them but never change or remove them.
GRANT SELECT, INSERT ON "model_calls" TO xyratek_app;--> statement-breakpoint
REVOKE UPDATE, DELETE ON "model_calls" FROM xyratek_app;
