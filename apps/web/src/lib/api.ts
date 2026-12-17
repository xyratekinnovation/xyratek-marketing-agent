// Server-side reads from apps/api. Every loader falls back to sample data, with a notice,
// so the dashboard still works when the API is not running.
import "server-only";
import { createApiClient } from "@xyratek/api-client";
import { env } from "@/env";
import { sampleServices, servicesFromApi, type ServicesData } from "@/lib/services";

const TIMEOUT_MS = 3000;

// The server-side address of the API: internal on the server, public URL in local development.
const API_BASE = env.API_URL ?? env.NEXT_PUBLIC_API_URL;

function client() {
  return API_BASE ? createApiClient(API_BASE) : null;
}

export async function loadServices(): Promise<ServicesData> {
  const api = client();
  if (!api)
    return sampleServices(
      "Showing sample data. Set NEXT_PUBLIC_API_URL (or API_URL) in .env to load services from the API.",
    );
  try {
    const { data, error } = await api.GET("/v1/services", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (error) {
      return sampleServices(
        `Showing sample data. The API answered: ${error.error.message} (request ${error.error.requestId ?? "unknown"}).`,
      );
    }
    return servicesFromApi(data.data);
  } catch {
    return sampleServices(`Showing sample data. The API at ${API_BASE} is not reachable; start it with pnpm dev.`);
  }
}
