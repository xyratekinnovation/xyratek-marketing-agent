// Plain-English meanings of the words used in the dashboard. Shown on the Glossary page and in the
// small "?" next to a word (see <Term> in components/help.tsx). Keep each meaning to one or two sentences.

export interface GlossaryEntry {
  term: string;
  meaning: string;
  /** Other names people use for it. */
  also?: string[];
}

export const GLOSSARY: Record<string, GlossaryEntry> = {
  agent: {
    term: "Agent",
    meaning:
      "A piece of the system that does one job with AI, such as researching brands or writing drafts. Agents never send anything on their own.",
  },
  aiModel: {
    term: "AI model",
    meaning:
      "The AI that does the writing or reading, such as Claude Haiku or Gemini Flash-Lite. Each page says which one it uses.",
    also: ["model"],
  },
  auditLog: {
    term: "Audit log",
    meaning: "The permanent record of every change and every send: who did it and when. Nobody can edit or delete it.",
  },
  bounce: {
    term: "Bounce",
    meaning:
      "An email that could not be delivered, usually because the address does not exist. Many bounces harm our sending reputation, so keep them under 3%.",
  },
  campaign: {
    term: "Campaign",
    meaning: "One offer sent to one group of brands in one country, with a set sequence of emails.",
  },
  complianceGate: {
    term: "Compliance gate",
    meaning:
      "The automatic check before every send: is the person allowed to be contacted, opted out, in the right country rules, within limits? If any check fails, the email is not sent.",
  },
  crawler: {
    term: "Crawler",
    meaning:
      "The part of the system that reads a brand's public website to fill in its store profile: platform, products, prices, marketplaces. It uses fixed rules, not AI, and leaves alone any site that asks bots not to read it.",
    also: ["website check"],
  },
  d2c: {
    term: "D2C",
    meaning: "Direct to consumer: a brand that sells to shoppers through its own website, not only through shops.",
  },
  draft: {
    term: "Draft",
    meaning: "An email the AI has written but nobody has approved yet. Drafts are never sent.",
  },
  firstTouch: {
    term: "First touch",
    meaning: "The first email a brand ever receives from us. A person always approves it.",
  },
  fitScore: {
    term: "Fit score",
    meaning: "How well a brand matches one offer's ideal customer, from 0 to 100, with the reasons. Higher is better.",
  },
  icp: {
    term: "ICP (ideal customer profile)",
    meaning:
      "The rules that describe the brands we want for an offer: countries, categories, store platform, size and so on.",
    also: ["ideal customer"],
  },
  lawfulBasis: {
    term: "Lawful basis",
    meaning:
      "The legal reason we may email a person. For most business contacts it is legitimate interest; some UK contacts need consent first.",
  },
  leadOffer: {
    term: "Lead offer",
    meaning:
      "A service the agents actively find buyers for. Right now: 3D configurators, 3D websites and e-commerce automation.",
  },
  liveData: {
    term: "Live data",
    meaning:
      "The page shows our real data. Sample data means fictional brands for learning the screens; nothing there is real.",
    also: ["sample data"],
  },
  optOut: {
    term: "Opt-out",
    meaning:
      "Someone asked not to be contacted again. They are added to the suppression list at once and never emailed again, from any mailbox.",
    also: ["unsubscribe"],
  },
  personalData: {
    term: "Personal data",
    meaning:
      "Anything about a person: name, email, phone, job title. Only AI models that do not train on what they read (Claude) may see it.",
  },
  pipeline: {
    term: "Pipeline",
    meaning: "Brands that showed interest, tracked from first meeting to signed project.",
  },
  role: {
    term: "Role",
    meaning:
      "What you may do here. Admin: everything. Growth manager: campaigns, rules and budgets. Reviewer: approves drafts. Viewer: looks only, with emails hidden.",
  },
  sendingDomain: {
    term: "Sending domain",
    meaning:
      "A separate web address we send campaigns from, so problems never affect xyratek.in. Each has its own mailboxes.",
  },
  sendWindow: {
    term: "Send window",
    meaning: "The hours approved emails go out, in the brand's own time zone, on working days.",
  },
  sequence: {
    term: "Sequence",
    meaning:
      "The first email plus its follow-ups and the days between them. Follow-ups go as replies in the same email thread. It stops as soon as the brand replies, bounces or asks to stop.",
  },
  signal: {
    term: "Signal",
    meaning:
      "A dated fact that suggests a brand may need us now, such as a funding round, a launch or a new hire. Each has a source.",
  },
  suppressionList: {
    term: "Suppression list",
    meaning: "Emails, domains and brands we must never contact. Checked before every send.",
  },
  tier: {
    term: "Tier",
    meaning:
      "A quick grade for a brand. A: strong fit, contact first. B: good fit. C: weak fit, usually not contacted.",
  },
  verifiedEmail: {
    term: "Verified email",
    meaning: "An address checked to exist before sending. Risky addresses are never sent to.",
  },
  warmUp: {
    term: "Warm-up",
    meaning:
      "The first 4–6 weeks of a new mailbox, sending a few normal emails a day so email providers learn to trust it. Campaigns start only after it.",
  },
  killSwitch: {
    term: "Pause all sending",
    meaning:
      "The button at the top of every page. It stops every send and every agent in the workspace at once. Admins and growth managers can use it.",
    also: ["kill switch"],
  },
};

export type GlossaryKey = keyof typeof GLOSSARY;
