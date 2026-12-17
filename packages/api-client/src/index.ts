// Typed client for apps/api. The types come from the API's OpenAPI document:
// after changing an endpoint, run `pnpm --filter @xyratek/api-client generate` and commit the result.
import createClient from "openapi-fetch";
import type { components, paths } from "./schema.js";

export type { components, paths };
export type Schemas = components["schemas"];
export type ApiService = Schemas["ServiceDto"];
export type ApiError = Schemas["ErrorResponse"];
export type ApiMe = Schemas["MeResponse"];
export type ApiTeam = Schemas["TeamResponse"];
export type ApiRole = Schemas["MemberDto"]["role"];

/** A client bound to one API base URL, for example http://localhost:4000. */
export function createApiClient(baseUrl: string, init: { headers?: Record<string, string> } = {}) {
  return createClient<paths>({ baseUrl, headers: init.headers });
}

export type ApiClient = ReturnType<typeof createApiClient>;
