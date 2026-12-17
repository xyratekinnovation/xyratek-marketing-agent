import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { authenticateSession, type Database, type Role, SAMPLE_WORKSPACE_ID, type WorkspaceAccess } from "@xyratek/db";
import type { Request } from "express";
import { DB } from "../database/database.module.js";
import { env } from "../env.js";

/** Who is calling and in which workspace, set by AuthGuard on every /v1 request. */
export interface Caller {
  userId: string;
  email: string;
  name: string;
  workspaceId: string;
  role: Role;
  /** Every workspace the person belongs to, for the workspace switcher. */
  workspaces: WorkspaceAccess[];
  /** True for the local-development stand-in user (AUTH_DEV_BYPASS); it has no row in users. */
  devBypass?: true;
}

type WithCaller = Request & { caller?: Caller };

// Better Auth's session cookie ("__Secure-" on HTTPS). Its value is "<token>.<signature>".
const SESSION_COOKIES = ["__Secure-better-auth.session_token", "better-auth.session_token"];

/** The session token from "Authorization: Bearer <token>" (web server to API) or the session cookie. */
export function sessionToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim() || undefined;
  const cookies = req.headers.cookie?.split(";").map((c) => c.trim()) ?? [];
  for (const name of SESSION_COOKIES) {
    const raw = cookies.find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
    if (raw) return decodeURIComponent(raw).split(".")[0] || undefined;
  }
  return undefined;
}

const ROLES_KEY = "roles";
/** Only these roles may call the route. Without it, any member may. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/**
 * Requires a signed-in member of the workspace. The workspace is the one named in the
 * "x-workspace-id" header, or the person's first. @Roles() narrows who may call a route.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<WithCaller>();
    req.caller = await this.identify(req);
    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (allowed && !allowed.includes(req.caller.role)) {
      throw new ForbiddenException("Your role does not allow this. Ask an admin.");
    }
    return true;
  }

  private async identify(req: Request): Promise<Caller> {
    const token = sessionToken(req);
    if (!token) {
      if (env.AUTH_DEV_BYPASS && env.NODE_ENV !== "production") {
        const workspaceId = env.DEV_WORKSPACE_ID ?? SAMPLE_WORKSPACE_ID;
        return {
          userId: "00000000-0000-4000-8000-00000000d0d0",
          email: "developer@localhost",
          name: "Developer",
          workspaceId,
          role: "admin",
          workspaces: [{ workspaceId, name: "Development workspace", slug: "dev", role: "admin" }],
          devBypass: true,
        };
      }
      throw new UnauthorizedException("Sign in to continue.");
    }
    const user = await authenticateSession(this.db, token);
    if (!user) throw new UnauthorizedException("Your session has ended. Sign in again.");

    const requested = req.headers["x-workspace-id"];
    const access =
      typeof requested === "string" ? user.workspaces.find((w) => w.workspaceId === requested) : user.workspaces[0];
    if (!access) throw new ForbiddenException("You do not have access to this workspace.");
    return {
      userId: user.userId,
      email: user.email,
      name: user.name,
      workspaceId: access.workspaceId,
      role: access.role,
      workspaces: user.workspaces,
    };
  }
}

/** The signed-in caller (see AuthGuard). */
export const CurrentCaller = createParamDecorator((_: unknown, context: ExecutionContext): Caller => {
  const caller = context.switchToHttp().getRequest<WithCaller>().caller;
  if (!caller) throw new Error("CurrentCaller used on a route without AuthGuard");
  return caller;
});
