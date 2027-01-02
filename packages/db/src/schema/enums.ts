import { pgEnum } from "drizzle-orm/pg-core";

export const membershipRole = pgEnum("membership_role", ["admin", "growth_manager", "reviewer", "viewer"]);
export const country = pgEnum("country", ["IN", "AE", "GB"]);
/** The three launch offers. Other services have no offer value. */
export const offer = pgEnum("offer", ["configurator", "site3d", "automation"]);
export const tier = pgEnum("tier", ["A", "B", "C"]);
export const leadStatus = pgEnum("lead_status", [
  "discovered",
  "researched",
  "qualified",
  "drafted",
  "approved",
  "in_sequence",
  "replied",
  "meeting",
  "closed",
]);
/** Why we may contact this person. "blocked_consent_required" means we may not, e.g. UK sole traders. */
export const lawfulBasis = pgEnum("lawful_basis", ["legitimate_interest", "consent", "blocked_consent_required"]);
export const emailStatus = pgEnum("email_status", ["unverified", "valid", "risky", "invalid"]);
export const storePlatform = pgEnum("store_platform", ["shopify", "woocommerce", "magento", "custom", "unknown"]);
export const suppressionKind = pgEnum("suppression_kind", ["email", "domain"]);
export const actorType = pgEnum("actor_type", ["user", "agent", "system"]);
/** Who serves a model call. */
export const modelProvider = pgEnum("model_provider", ["anthropic", "gemini"]);
/**
 * What a model call contains. "personal" (names, emails, phone numbers) may only go to providers
 * whose terms do not use inputs for training (AGENTS.md rule 4); the model gateway enforces this.
 */
export const dataClass = pgEnum("data_class", ["public", "personal"]);
export const modelCallStatus = pgEnum("model_call_status", ["ok", "error", "refused"]);
/** draft: being set up; nothing goes out. active and paused arrive with sending (PR 23). */
export const campaignStatus = pgEnum("campaign_status", ["draft", "active", "paused", "completed"]);
/** Where a brand stands in a campaign. "removed" keeps the row so a refresh does not add the brand back. */
export const campaignLeadStatus = pgEnum("campaign_lead_status", ["planned", "removed", "in_sequence", "finished"]);
/**
 * An email's life. drafted: written, waiting for review (PR 21). skipped: could not be written (no contact we may
 * email). approved and rejected come from the review queue; sent and bounced from sending (PR 23, 24).
 */
export const messageStatus = pgEnum("message_status", [
  "drafted",
  "skipped",
  "approved",
  "rejected",
  "sent",
  "bounced",
]);
/** What kind of email came back, decided by fixed rules (no AI). */
export const replyKind = pgEnum("reply_kind", ["reply", "auto_reply", "bounce", "opt_out"]);
/** How a person sorted a reply in the Inbox. */
export const replySort = pgEnum("reply_sort", ["interested", "later", "not_interested", "wrong_person", "opt_out"]);
