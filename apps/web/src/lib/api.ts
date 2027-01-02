// Server-side calls to apps/api, as the signed-in person. Read loaders fall back to sample data with
// a notice, so the dashboard still works when the API is not running.
import "server-only";
import { type ApiMe, type ApiRole, type ApiTeam, createApiClient, type Schemas } from "@xyratek/api-client";
import { cookies, headers } from "next/headers";
import { env } from "@/env";
import { getAuth } from "@/lib/auth";
import { type AuditEntry, type ConsoleData, type RunsQuery, sampleConsole } from "@/lib/agents";
import {
  type CompanyView,
  companyFromApi,
  type LeadQuery,
  type LeadsData,
  leadsFromApi,
  PAGE_SIZE,
  sampleCompany,
  sampleLeads,
} from "@/lib/leads";
import {
  type AudiencePreview,
  type AudienceSettings,
  type Campaign,
  type CampaignGate,
  type CampaignMessage,
  type CampaignOptions,
  type CampaignsData,
  type CampaignStep,
  sampleCampaigns,
  sampleOptions,
} from "@/lib/campaigns";
import { type InboxItem, type InboxShow, type ReplySort, sampleInbox } from "@/lib/inbox";
import { type RejectReason, type ReviewItem, sampleReview } from "@/lib/review";
import { sampleServices, servicesFromApi, type ServicesData } from "@/lib/services";
import type { Country } from "@/lib/types";

const TIMEOUT_MS = 3000;

// The server-side address of the API: internal on the server, public URL in local development.
const API_BASE = env.API_URL ?? env.NEXT_PUBLIC_API_URL;

/** Remembers which workspace a person is working in, when they belong to several. */
export const WORKSPACE_COOKIE = "xyratek_workspace";

/** The signed-in person's session token, or null if signed out. In dev bypass the API needs none. */
async function sessionToken(): Promise<string | null | "bypass"> {
  if (env.AUTH_DEV_BYPASS) return "bypass";
  const session = await getAuth().api.getSession({ headers: await headers() });
  return session?.session.token ?? null;
}

/** An API client that acts as the signed-in person in their chosen workspace; null when signed out. */
async function client() {
  if (!API_BASE) return null;
  const token = await sessionToken();
  if (!token) return null;
  const workspace = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  return createApiClient(API_BASE, {
    headers: {
      ...(token === "bypass" ? {} : { authorization: `Bearer ${token}` }),
      ...(workspace ? { "x-workspace-id": workspace } : {}),
    },
  });
}

export type MeState =
  | { state: "ok"; me: ApiMe }
  | { state: "signed_out" }
  | { state: "no_access"; message: string }
  | { state: "api_down"; message: string };

/** Who is signed in and their role. Every page in the app checks this first (app/(app)/layout.tsx). */
export async function loadMe(): Promise<MeState> {
  if (!API_BASE) return { state: "api_down", message: "Set NEXT_PUBLIC_API_URL (or API_URL) in .env." };
  const api = await client();
  if (!api) return { state: "signed_out" };
  try {
    const { data, error, response } = await api.GET("/v1/me", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (data) return { state: "ok", me: data };
    if (response.status === 401) return { state: "signed_out" };
    return { state: "no_access", message: error?.error.message ?? "You do not have access." };
  } catch {
    return { state: "api_down", message: `The API at ${API_BASE} is not reachable; start it with pnpm dev.` };
  }
}

export async function loadServices(): Promise<ServicesData> {
  const api = await client();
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

export type TeamState = { state: "ok"; team: ApiTeam } | { state: "error"; message: string };

export async function loadTeam(): Promise<TeamState> {
  const api = await client();
  if (!api) return { state: "error", message: "Sign in to see the team." };
  try {
    const { data, error } = await api.GET("/v1/team", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return data
      ? { state: "ok", team: data }
      : { state: "error", message: error?.error.message ?? "Could not load the team." };
  } catch {
    return { state: "error", message: `The API at ${API_BASE} is not reachable.` };
  }
}

/** Result of a change made from a form: an error message to show, or nothing when it worked. */
export type ActionResult = { error?: string };

async function act(
  run: (api: NonNullable<Awaited<ReturnType<typeof client>>>) => Promise<{ error?: { error: { message: string } } }>,
): Promise<ActionResult> {
  const api = await client();
  if (!api) return { error: "Your session has ended. Sign in again." };
  try {
    const { error } = await run(api);
    return error ? { error: error.error.message } : {};
  } catch {
    return { error: "The API is not reachable. Try again in a moment." };
  }
}

export const teamApi = {
  invite: (email: string, role: ApiRole) => act((api) => api.POST("/v1/team/invitations", { body: { email, role } })),
  revoke: (id: string) => act((api) => api.DELETE("/v1/team/invitations/{id}", { params: { path: { id } } })),
  changeRole: (userId: string, role: ApiRole) =>
    act((api) => api.PATCH("/v1/team/members/{userId}", { params: { path: { userId } }, body: { role } })),
  remove: (userId: string) => act((api) => api.DELETE("/v1/team/members/{userId}", { params: { path: { userId } } })),
};

type ServiceBody = Schemas["ServiceBody"];
type ServicePatch = Schemas["ServicePatch"];
type IcpBody = Schemas["IcpBody"];
type IcpPatch = Schemas["IcpPatch"];
export type MatchPreview = Schemas["MatchPreviewResponse"];

export const servicesApi = {
  create: (body: ServiceBody) => act((api) => api.POST("/v1/services", { body })),
  update: (id: string, body: ServicePatch) =>
    act((api) => api.PATCH("/v1/services/{id}", { params: { path: { id } }, body })),
  createIcp: (serviceId: string, body: IcpBody) =>
    act((api) => api.POST("/v1/services/{id}/icps", { params: { path: { id: serviceId } }, body })),
  updateIcp: (id: string, body: IcpPatch) =>
    act((api) => api.PATCH("/v1/icps/{id}", { params: { path: { id } }, body })),
  /** How many companies fit some rules, without saving them. */
  async preview(rules: IcpBody["rules"]): Promise<{ data?: MatchPreview; error?: string }> {
    const api = await client();
    if (!api) return { error: "Your session has ended. Sign in again." };
    try {
      const { data, error } = await api.POST("/v1/icps/preview", { body: { rules: rules ?? {} } });
      return data ? { data } : { error: error?.error.message ?? "Could not check the rules." };
    } catch {
      return { error: "The API is not reachable. Try again in a moment." };
    }
  },
};

/** The Leads page, filtered and paged by the API; sample data when the API cannot be reached. */
export async function loadLeads(query: LeadQuery): Promise<LeadsData> {
  const api = await client();
  if (!api)
    return sampleLeads(query, "Showing sample data. Set NEXT_PUBLIC_API_URL (or API_URL) in .env to load leads.");
  try {
    const { data, error } = await api.GET("/v1/leads", {
      params: {
        query: {
          country: query.country,
          offer: query.offer,
          tier: query.tier,
          status: query.status,
          q: query.q,
          sort: query.sort,
          limit: PAGE_SIZE,
          offset: query.offset,
        },
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (error) return sampleLeads(query, `Showing sample data. The API answered: ${error.error.message}`);
    return leadsFromApi(data, query);
  } catch {
    return sampleLeads(query, `Showing sample data. The API at ${API_BASE} is not reachable; start it with pnpm dev.`);
  }
}

export type CompanyState =
  { state: "ok"; company: CompanyView } | { state: "not_found" } | { state: "error"; message: string };

/** One brand for Company 360. Sample ids (co_…) always show sample data. */
export async function loadCompany(id: string): Promise<CompanyState> {
  const sample = sampleCompany(id);
  if (sample) return { state: "ok", company: sample };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { state: "not_found" };
  const api = await client();
  if (!api) return { state: "error", message: "Sign in and set NEXT_PUBLIC_API_URL to see this brand." };
  try {
    const { data, error, response } = await api.GET("/v1/companies/{id}", {
      params: { path: { id } },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (data) return { state: "ok", company: companyFromApi(data) };
    if (response.status === 404) return { state: "not_found" };
    return { state: "error", message: error?.error.message ?? "Could not load this brand." };
  } catch {
    return { state: "error", message: `The API at ${API_BASE} is not reachable; start it with pnpm dev.` };
  }
}

export const leadsApi = {
  requestWebsiteCheck: (id: string) =>
    act((api) => api.POST("/v1/companies/{id}/website-check", { params: { path: { id } } })),
  act: (leadIds: string[], action: "assign_to_me" | "unassign" | "do_not_contact") =>
    act((api) => api.POST("/v1/leads/actions", { body: { leadIds, action } })),
  async export(query: LeadQuery): Promise<{ csv?: string; rows?: number; error?: string }> {
    const api = await client();
    if (!api) return { error: "Your session has ended. Sign in again." };
    try {
      const { offset: _offset, ...filters } = query;
      const { data, error } = await api.POST("/v1/leads/export", { body: filters });
      return data ? { csv: data.csv, rows: data.rows } : { error: error?.error.message ?? "Could not export." };
    } catch {
      return { error: "The API is not reachable. Try again in a moment." };
    }
  },
};

export type ImportPreview = Schemas["PreviewResponse"];
export type ImportResult = Schemas["ImportResponse"];
export type ImportRequest = Schemas["ImportBody"];

export const importsApi = {
  async preview(body: ImportRequest): Promise<{ data?: ImportPreview; error?: string }> {
    const api = await client();
    if (!api) return { error: "Your session has ended. Sign in again." };
    try {
      const { data, error } = await api.POST("/v1/imports/preview", { body });
      return data ? { data } : { error: error?.error.message ?? "Could not read the file." };
    } catch {
      return { error: "The API is not reachable. Try again in a moment." };
    }
  },
  async run(body: ImportRequest): Promise<{ data?: ImportResult; error?: string }> {
    const api = await client();
    if (!api) return { error: "Your session has ended. Sign in again." };
    try {
      const { data, error } = await api.POST("/v1/imports", { body });
      return data ? { data } : { error: error?.error.message ?? "Could not import the file." };
    } catch {
      return { error: "The API is not reachable. Try again in a moment." };
    }
  },
};

/** The Agent console: summaries, spend and recent runs. Sample data when the API cannot be reached. */
export async function loadConsole(query: RunsQuery): Promise<ConsoleData> {
  const api = await client();
  if (!api) return sampleConsole(query, "Showing sample data. Set NEXT_PUBLIC_API_URL (or API_URL) in .env.");
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const [summary, runs] = await Promise.all([
      api.GET("/v1/agents", { signal }),
      api.GET("/v1/agents/runs", {
        params: {
          query: { agent: query.agent, problems: query.problems ? "true" : undefined, before: query.before, limit: 50 },
        },
        signal,
      }),
    ]);
    if (!summary.data || !runs.data) {
      const msg = summary.error?.error.message ?? runs.error?.error.message ?? "unknown error";
      return sampleConsole(query, `Showing sample data. The API answered: ${msg}`);
    }
    return { ...summary.data, runs: runs.data.data, next: runs.data.next, query };
  } catch {
    return sampleConsole(
      query,
      `Showing sample data. The API at ${API_BASE} is not reachable; start it with pnpm dev.`,
    );
  }
}

export type AuditState =
  { state: "ok"; entries: AuditEntry[]; next: string | null } | { state: "error"; message: string };

/** The audit log, for admins and growth managers. */
export async function loadAudit(before?: string): Promise<AuditState> {
  const api = await client();
  if (!api) return { state: "error", message: "Sign in to see the audit log." };
  try {
    const { data, error } = await api.GET("/v1/audit", {
      params: { query: { before, limit: 100 } },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return data
      ? { state: "ok", entries: data.data, next: data.next }
      : { state: "error", message: error?.error.message ?? "Could not load the audit log." };
  } catch {
    return { state: "error", message: `The API at ${API_BASE} is not reachable.` };
  }
}

/** The Campaigns page. Sample data when the API cannot be reached. */
export async function loadCampaigns(): Promise<CampaignsData> {
  const api = await client();
  if (!api) return sampleCampaigns("Showing sample data. Set NEXT_PUBLIC_API_URL (or API_URL) in .env.");
  try {
    const { data, error } = await api.GET("/v1/campaigns", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!data) return sampleCampaigns(`Showing sample data. The API answered: ${error?.error.message}`);
    return { campaigns: data };
  } catch {
    return sampleCampaigns(`Showing sample data. The API at ${API_BASE} is not reachable; start it with pnpm dev.`);
  }
}

export type CampaignState =
  { state: "ok"; campaign: Campaign } | { state: "not_found" } | { state: "error"; message: string };

export async function loadCampaign(id: string): Promise<CampaignState> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { state: "not_found" };
  const api = await client();
  if (!api) return { state: "error", message: "Sign in and set NEXT_PUBLIC_API_URL to see this campaign." };
  try {
    const { data, error, response } = await api.GET("/v1/campaigns/{id}", {
      params: { path: { id } },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (data) return { state: "ok", campaign: data };
    if (response.status === 404) return { state: "not_found" };
    return { state: "error", message: error?.error.message ?? "Could not load this campaign." };
  } catch {
    return { state: "error", message: `The API at ${API_BASE} is not reachable; start it with pnpm dev.` };
  }
}

export type OptionsState = { options: CampaignOptions; sample?: boolean; notice?: string };

/** What the New campaign wizard can choose from; sample options (nothing saved) without the API. */
export async function loadCampaignOptions(): Promise<OptionsState> {
  const api = await client();
  if (!api) return { options: sampleOptions(), sample: true, notice: "Sample only: set NEXT_PUBLIC_API_URL to save." };
  try {
    const { data, error } = await api.GET("/v1/campaigns/options", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (data) return { options: data };
    return { options: sampleOptions(), sample: true, notice: `Sample only. The API answered: ${error?.error.message}` };
  } catch {
    return { options: sampleOptions(), sample: true, notice: `Sample only. The API at ${API_BASE} is not reachable.` };
  }
}

export const campaignsApi = {
  async preview(body: AudienceSettings): Promise<{ data?: AudiencePreview; error?: string }> {
    const api = await client();
    if (!api) return { error: "Your session has ended. Sign in again." };
    try {
      const { data, error } = await api.POST("/v1/campaigns/preview", { body });
      return data ? { data } : { error: error?.error.message ?? "Could not count the audience." };
    } catch {
      return { error: "The API is not reachable. Try again in a moment." };
    }
  },
  async create(
    body: AudienceSettings & { name: string; steps: CampaignStep[]; dailyCap: number },
  ): Promise<{ id?: string; error?: string }> {
    const api = await client();
    if (!api) return { error: "Your session has ended. Sign in again." };
    try {
      const { data, error } = await api.POST("/v1/campaigns", { body });
      return data ? { id: data.id } : { error: error?.error.message ?? "Could not create the campaign." };
    } catch {
      return { error: "The API is not reachable. Try again in a moment." };
    }
  },
  update: (id: string, body: { name?: string; steps?: CampaignStep[]; dailyCap?: number }) =>
    act((api) => api.PATCH("/v1/campaigns/{id}", { params: { path: { id } }, body })),
  refresh: (id: string) => act((api) => api.POST("/v1/campaigns/{id}/refresh", { params: { path: { id } } })),
  requestPlan: (id: string) => act((api) => api.POST("/v1/campaigns/{id}/plan", { params: { path: { id } } })),
  requestDrafts: (id: string) => act((api) => api.POST("/v1/campaigns/{id}/drafts", { params: { path: { id } } })),
  start: (id: string) => act((api) => api.POST("/v1/campaigns/{id}/start", { params: { path: { id } } })),
  pause: (id: string) => act((api) => api.POST("/v1/campaigns/{id}/pause", { params: { path: { id } } })),
  brands: (id: string, companyIds: string[], action: "remove" | "restore") =>
    act((api) => api.POST("/v1/campaigns/{id}/brands", { params: { path: { id } }, body: { companyIds, action } })),
  remove: (id: string) => act((api) => api.DELETE("/v1/campaigns/{id}", { params: { path: { id } } })),
};

/** A campaign's emails; empty when they cannot be loaded (the campaign page shows the rest). */
export async function loadCampaignMessages(id: string): Promise<CampaignMessage[]> {
  const api = await client();
  if (!api) return [];
  try {
    const { data } = await api.GET("/v1/campaigns/{id}/messages", {
      params: { path: { id } },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return data ?? [];
  } catch {
    return [];
  }
}

export type ReviewState = { items: ReviewItem[]; total: number; sample?: boolean; notice?: string };

/** The review queue; sample drafts when the API cannot be reached. */
export async function loadReviewQueue(campaignId?: string): Promise<ReviewState> {
  const api = await client();
  if (!api)
    return { ...sampleReview(), sample: true, notice: "Showing sample drafts. Set NEXT_PUBLIC_API_URL in .env." };
  try {
    const { data, error } = await api.GET("/v1/review", {
      params: { query: campaignId ? { campaignId } : {} },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (data) return { items: data.data, total: data.total };
    return {
      ...sampleReview(),
      sample: true,
      notice: `Showing sample drafts. The API answered: ${error?.error.message}`,
    };
  } catch {
    return {
      ...sampleReview(),
      sample: true,
      notice: `Showing sample drafts. The API at ${API_BASE} is not reachable.`,
    };
  }
}

/** Emails waiting for review, for the menu badge; null when unknown. */
export async function loadReviewCount(): Promise<number | null> {
  const api = await client();
  if (!api) return null;
  try {
    const { data } = await api.GET("/v1/review/count", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return data?.waiting ?? null;
  } catch {
    return null;
  }
}

export const reviewApi = {
  approve: (id: string, body: { subject?: string; body?: string }) =>
    act((api) => api.POST("/v1/messages/{id}/approve", { params: { path: { id } }, body })),
  reject: (id: string, reason: RejectReason, note?: string) =>
    act((api) => api.POST("/v1/messages/{id}/reject", { params: { path: { id } }, body: { reason, note } })),
  redraft: (id: string) => act((api) => api.POST("/v1/messages/{id}/redraft", { params: { path: { id } } })),
};

export type Compliance = Schemas["ComplianceDto"];

/** The kill switch and country rules; null when the API cannot be reached. */
export async function loadCompliance(): Promise<Compliance | null> {
  const api = await client();
  if (!api) return null;
  try {
    const { data } = await api.GET("/v1/compliance", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return data ?? null;
  } catch {
    return null;
  }
}

/** What the gate says about a campaign's approved emails; null when unknown. */
export async function loadCampaignGate(id: string): Promise<CampaignGate | null> {
  const api = await client();
  if (!api) return null;
  try {
    const { data } = await api.GET("/v1/campaigns/{id}/gate", {
      params: { path: { id } },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return data ?? null;
  } catch {
    return null;
  }
}

export const complianceApi = {
  pause: () => act((api) => api.POST("/v1/compliance/pause")),
  resume: () => act((api) => api.POST("/v1/compliance/resume")),
  confirm: (country: Country, note: string) =>
    act((api) =>
      api.POST("/v1/compliance/countries/{country}/confirm", { params: { path: { country } }, body: { note } }),
    ),
  withdraw: (country: Country) =>
    act((api) => api.DELETE("/v1/compliance/countries/{country}/confirm", { params: { path: { country } } })),
};

export type Mailboxes = Schemas["MailboxesDto"];

export async function loadMailboxes(): Promise<Mailboxes | null> {
  const api = await client();
  if (!api) return null;
  try {
    const { data } = await api.GET("/v1/mailboxes", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return data ?? null;
  } catch {
    return null;
  }
}

export const mailboxesApi = {
  async connectUrl(redirectUri: string): Promise<{ url?: string; error?: string }> {
    const api = await client();
    if (!api) return { error: "Your session has ended. Sign in again." };
    try {
      const { data, error } = await api.POST("/v1/mailboxes/connect-url", { body: { redirectUri } });
      return data ? { url: data.url } : { error: error?.error.message ?? "Could not start connecting." };
    } catch {
      return { error: "The API is not reachable. Try again in a moment." };
    }
  },
  async complete(body: {
    code: string;
    state: string;
    redirectUri: string;
  }): Promise<{ email?: string; error?: string }> {
    const api = await client();
    if (!api) return { error: "Your session has ended. Sign in again, then connect the mailbox again." };
    try {
      const { data, error } = await api.POST("/v1/mailboxes/complete", { body });
      return data ? { email: data.email } : { error: error?.error.message ?? "Could not connect the mailbox." };
    } catch {
      return { error: "The API is not reachable. Try connecting again in a moment." };
    }
  },
  setLimit: (id: string, dailyLimit: number) =>
    act((api) => api.PATCH("/v1/mailboxes/{id}", { params: { path: { id } }, body: { dailyLimit } })),
  remove: (id: string) => act((api) => api.DELETE("/v1/mailboxes/{id}", { params: { path: { id } } })),
  test: (id: string) => act((api) => api.POST("/v1/mailboxes/{id}/test", { params: { path: { id } } })),
};

export type InboxState =
  { state: "ok"; data: InboxItem[]; toSort: number; sample?: boolean; notice?: string } | { state: "forbidden" };

/** The Inbox; sample replies when the API cannot be reached. */
export async function loadInbox(show: InboxShow): Promise<InboxState> {
  const api = await client();
  if (!api)
    return {
      state: "ok",
      ...sampleInbox(),
      sample: true,
      notice: "Showing sample replies. Set NEXT_PUBLIC_API_URL in .env.",
    };
  try {
    const { data, response } = await api.GET("/v1/inbox", {
      params: { query: { show } },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (data) return { state: "ok", data: data.data, toSort: data.toSort };
    if (response.status === 403) return { state: "forbidden" };
    return {
      state: "ok",
      ...sampleInbox(),
      sample: true,
      notice: "Showing sample replies: the API could not load the Inbox.",
    };
  } catch {
    return {
      state: "ok",
      ...sampleInbox(),
      sample: true,
      notice: `Showing sample replies. The API at ${API_BASE} is not reachable.`,
    };
  }
}

/** Replies waiting to be sorted, for the menu badge; null when unknown. */
export async function loadInboxCount(): Promise<number | null> {
  const api = await client();
  if (!api) return null;
  try {
    const { data } = await api.GET("/v1/inbox/count", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return data?.toSort ?? null;
  } catch {
    return null;
  }
}

export const inboxApi = {
  sort: (id: string, as: ReplySort) =>
    act((api) => api.POST("/v1/replies/{id}/sort", { params: { path: { id } }, body: { as } })),
};
