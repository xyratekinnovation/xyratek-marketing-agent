import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiProperty, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { ROLES, type Role } from "@xyratek/db";
import { AuthGuard, type Caller, CurrentCaller } from "../common/auth.guard.js";
import { ErrorResponse } from "../common/errors.js";

class WorkspaceDto {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty() name: string;
  @ApiProperty() slug: string;
  @ApiProperty({ enum: ROLES }) role: Role;
}

class MeResponse {
  @ApiProperty({ format: "uuid" }) id: string;
  @ApiProperty() email: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: WorkspaceDto, description: "The workspace this request acts on." }) workspace: WorkspaceDto;
  @ApiProperty({ type: [WorkspaceDto] }) workspaces: WorkspaceDto[];
}

@ApiTags("me")
@Controller("v1/me")
@UseGuards(AuthGuard)
export class MeController {
  @Get()
  @ApiOperation({ operationId: "getMe", summary: "The signed-in person, their role and workspaces" })
  @ApiOkResponse({ type: MeResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  me(@CurrentCaller() caller: Caller): MeResponse {
    const workspaces = caller.workspaces.map((w) => ({ id: w.workspaceId, name: w.name, slug: w.slug, role: w.role }));
    return {
      id: caller.userId,
      email: caller.email,
      name: caller.name,
      workspace: workspaces.find((w) => w.id === caller.workspaceId)!,
      workspaces,
    };
  }
}
