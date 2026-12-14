-- Permissions for the app role, and an append-only audit log.
-- The app connects as the database owner and switches to xyratek_app inside every workspace
-- transaction (SET LOCAL ROLE), so the row-level security policies from 0000 always apply.

GRANT USAGE ON SCHEMA public TO xyratek_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO xyratek_app;--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO xyratek_app;--> statement-breakpoint
-- Tables created by later migrations get the same grants automatically.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO xyratek_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO xyratek_app;--> statement-breakpoint

-- The audit log is append-only for the app.
REVOKE UPDATE, DELETE ON audit_log FROM xyratek_app;--> statement-breakpoint

-- And for everyone else too: a trigger rejects any UPDATE or DELETE, even from the owner.
CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only: % is not allowed', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;--> statement-breakpoint
CREATE TRIGGER audit_log_no_update_or_delete
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
