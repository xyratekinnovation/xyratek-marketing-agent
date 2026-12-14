import { ApiProperty } from "@nestjs/swagger";

class ErrorBody {
  @ApiProperty({ example: "not_found", description: "Stable, machine-readable error code." })
  code: string;

  @ApiProperty({ example: "No route for GET /v1/nothing" })
  message: string;

  @ApiProperty({ required: false, description: "Quote this id when reporting a problem; it is in the logs." })
  requestId?: string;
}

/** Every error response has this shape. */
export class ErrorResponse {
  @ApiProperty({ type: ErrorBody })
  error: ErrorBody;
}
