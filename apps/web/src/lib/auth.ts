// Sign-in server (Better Auth): Sign in with Google, for invited people only.
// Users and sessions live in the platform database (packages/db, tables users, sessions, accounts,
// verifications). Server-only: never import this from a client component.
import "server-only";
import { acceptInvitations, createDb, maySignIn, schema } from "@xyratek/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { env } from "@/env";

/** Better Auth's error code when sign-in is refused because the email was not invited. */
export const NOT_INVITED = "not_invited";

function createAuth() {
  if (!env.DATABASE_URL || !env.BETTER_AUTH_SECRET) {
    throw new Error(
      "Sign-in needs DATABASE_URL and BETTER_AUTH_SECRET in the web app's environment (docs/sign-in.md).",
    );
  }
  const { db } = createDb(env.DATABASE_URL, { max: 5 });
  return betterAuth({
    appName: "Xyratek Growth Engine",
    baseURL: env.NEXT_PUBLIC_APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.NEXT_PUBLIC_APP_URL],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        users: schema.users,
        sessions: schema.sessions,
        accounts: schema.accounts,
        verifications: schema.verifications,
      },
    }),
    user: { modelName: "users" },
    session: {
      modelName: "sessions",
      expiresIn: 60 * 60 * 24 * 7, // a week
      updateAge: 60 * 60 * 24, // extended at most once a day while in use
    },
    account: {
      modelName: "accounts",
      // We never call Google on the person's behalf; if tokens are stored, they are encrypted.
      encryptOAuthTokens: true,
    },
    verification: { modelName: "verifications" },
    advanced: { database: { generateId: "uuid" } },
    // Google is the only way in: no email-and-password accounts.
    emailAndPassword: { enabled: false },
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              // Always let the person choose which Google account to use.
              prompt: "select_account",
            },
          }
        : {},
    databaseHooks: {
      user: {
        create: {
          // Only invited people get an account.
          before: async (user) => {
            if (!(await maySignIn(db, user.email))) {
              throw new APIError("FORBIDDEN", { message: NOT_INVITED });
            }
          },
        },
      },
      session: {
        create: {
          // Each sign-in turns any new invitations into memberships.
          after: async (session) => {
            await acceptInvitations(db, session.userId);
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

/** The sign-in server, created on first use so builds do not need the database or secrets. */
export function getAuth() {
  auth ??= createAuth();
  return auth;
}

export const googleConfigured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
