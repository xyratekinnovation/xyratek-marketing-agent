CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"email" "citext" NOT NULL,
	"role" "membership_role" DEFAULT 'viewer' NOT NULL,
	"invited_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "image" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_provider_account" ON "accounts" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "accounts_user" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_open" ON "invitations" USING btree ("workspace_id","email") WHERE "invitations"."accepted_at" is null and "invitations"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "sessions_user" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE POLICY "workspace_isolation" ON "invitations" AS PERMISSIVE FOR ALL TO "xyratek_app" USING ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK ("workspace_id" = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
-- ---------- Access for the app role ----------
-- Sign-in secrets are for the auth server (the web app's owner connection) only.
REVOKE ALL ON "sessions", "accounts", "verifications" FROM xyratek_app;--> statement-breakpoint
-- People's names and emails can be read (team lists) but only the auth server changes them.
REVOKE INSERT, UPDATE, DELETE ON "users" FROM xyratek_app;--> statement-breakpoint
GRANT SELECT ON "users" TO xyratek_app;--> statement-breakpoint
-- Invitations are created and revoked by admins through the API, inside their workspace.
GRANT SELECT, INSERT, UPDATE ON "invitations" TO xyratek_app;--> statement-breakpoint
REVOKE DELETE ON "invitations" FROM xyratek_app;--> statement-breakpoint

-- ---------- Narrow lookups across workspaces ----------
-- Row-level security keeps each workspace's rows apart, but signing in needs a few answers that span
-- workspaces. These functions give exactly those answers and nothing else. SECURITY DEFINER runs them
-- as their owner; the fixed search_path stops a caller swapping in look-alike tables.

-- The person behind a session token, if the session is still valid.
CREATE FUNCTION app_session_user(session_token text)
RETURNS TABLE (user_id uuid, email citext, name text, image text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.email, u.name, u.image
  FROM sessions s JOIN users u ON u.id = s.user_id
  WHERE s.token = session_token AND s.expires_at > now()
$$;--> statement-breakpoint

-- The workspaces a person belongs to, with their role in each.
CREATE FUNCTION app_user_workspaces(member_id uuid)
RETURNS TABLE (workspace_id uuid, workspace_name text, workspace_slug text, role membership_role)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT w.id, w.name, w.slug, m.role
  FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
  WHERE m.user_id = member_id
  ORDER BY m.created_at
$$;--> statement-breakpoint

-- Whether an email may sign in: it has an open invitation or is already a member somewhere.
CREATE FUNCTION app_may_sign_in(candidate citext)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM invitations i
    WHERE i.email = candidate AND i.accepted_at IS NULL AND i.revoked_at IS NULL
  ) OR EXISTS (
    SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = candidate
  )
$$;--> statement-breakpoint

-- Turns a person's open invitations into memberships. Returns how many were accepted.
CREATE FUNCTION app_accept_invitations(member_id uuid)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  accepted integer;
BEGIN
  WITH open AS (
    UPDATE invitations i SET accepted_at = now()
    FROM users u
    WHERE u.id = member_id AND i.email = u.email AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    RETURNING i.workspace_id, i.role
  ), added AS (
    INSERT INTO memberships (workspace_id, user_id, role)
    SELECT workspace_id, member_id, role FROM open
    ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = excluded.role
    RETURNING 1
  )
  SELECT count(*) INTO accepted FROM added;
  RETURN accepted;
END
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION app_session_user(text), app_user_workspaces(uuid), app_may_sign_in(citext), app_accept_invitations(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_session_user(text), app_user_workspaces(uuid) TO xyratek_app;
