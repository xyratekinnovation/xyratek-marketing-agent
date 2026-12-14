import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { SAMPLE_WORKSPACE_ID } from "@xyratek/db";
import { env } from "../env.js";

type WithWorkspace = { workspaceId?: string };

/**
 * Decides which workspace a request acts on. Until sign-in arrives (roadmap PR 8) there are no
 * users: in development and test every request uses DEV_WORKSPACE_ID (the seeded sample by
 * default); in production every request is refused, so nothing is exposed before auth exists.
 */
@Injectable()
export class WorkspaceGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    if (env.NODE_ENV === "production") {
      throw new UnauthorizedException("Sign-in is not available yet.");
    }
    context.switchToHttp().getRequest<WithWorkspace>().workspaceId = env.DEV_WORKSPACE_ID ?? SAMPLE_WORKSPACE_ID;
    return true;
  }
}

/** The workspace the WorkspaceGuard picked for this request. */
export const WorkspaceId = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const id = context.switchToHttp().getRequest<WithWorkspace>().workspaceId;
  if (!id) throw new Error("WorkspaceId used on a route without WorkspaceGuard");
  return id;
});
