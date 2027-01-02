// The help shown on every page: what it is for, who uses it, step by step, and what AI does there.
// Written for teammates who are not technical. Edit the words here; every page, the Team handbook
// and the "AI on this page" labels read from this one file.
//
// Keep it true: say "Not built yet" for work that is still planned, and give the PR that builds it.
import type { ModelRole } from "@xyratek/ai/catalog";
import type { Role } from "@/components/account";

export type GuideKey =
  | "dashboard"
  | "review"
  | "inbox"
  | "leads"
  | "company"
  | "pipeline"
  | "campaigns"
  | "newCampaign"
  | "campaign"
  | "content"
  | "analytics"
  | "agents"
  | "services"
  | "import"
  | "settings";

export interface AiTask {
  /** What the AI does, in a few words. */
  task: string;
  /** Which model role does it; the label shows the models from the gateway's own list. */
  role: ModelRole;
  /** "personal": sees names or job titles, so only models that do not train on inputs may do it. */
  data: "public" | "personal";
  /** One sentence: what it reads and what it produces. */
  detail: string;
  /** Not built yet: the pull request that builds it. */
  plannedIn?: string;
}

export interface Guide {
  title: string;
  /** One sentence: why this page exists. */
  purpose: string;
  /** Who works here and how often. */
  who: { roles: Role[]; when: string };
  /** What to do, in order. Each step starts with a verb. */
  steps: string[];
  /** AI used on this page. Empty means no AI: say what does the work instead in noAi. */
  ai: AiTask[];
  noAi?: string;
  /** Common problems and what to do. */
  problems?: { if: string; then: string }[];
  /** Whether the page shows real data yet. */
  data: "live" | "partly" | "sample" | "none";
  /** For "partly": which parts are live. */
  liveNote?: string;
}

export const GUIDES: Record<GuideKey, Guide> = {
  dashboard: {
    title: "Dashboard",
    purpose: "Your starting point: what needs you today, and whether everything else is running.",
    who: { roles: ["admin", "growth_manager", "reviewer", "viewer"], when: "Every morning, 2 minutes" },
    steps: [
      "Read the My work today list. It changes with your role.",
      "Open the first item and finish it before starting the next.",
      "Glance at the numbers. A sudden drop in replies or a rise in bounces is worth telling the growth manager.",
    ],
    ai: [],
    noAi: "No AI on this page. It counts what the other pages hold.",
    data: "sample",
  },

  review: {
    title: "Review queue",
    purpose:
      "Check every email the drafting agent writes before it can be sent. Nothing reaches a brand without a person's approval.",
    who: { roles: ["reviewer", "growth_manager", "admin"], when: "Every working day, about 20 minutes" },
    steps: [
      "Open the first email. The findings it relies on, with links to their pages, are on the right.",
      "Check every claim in the email against those findings. If something has no finding behind it, edit it out or reject.",
      "Check the person and the send checks: right company, sensible job title, nothing in red.",
      "Fix the wording if needed with Edit. Keep the last line (how to stop further emails) as it is.",
      "Press Approve. The email waits for sending; it is not sent at once.",
      "If it is wrong, press Reject and pick the reason. “Not a fit” and “Do not contact” take the brand out of the campaign; the next brand in line is drafted instead.",
      "Write again throws the email away and the agent writes a new one within two minutes.",
      "Follow-ups (email 2, email 3) arrive here about a day before they are due. Read them like first emails; they go out as replies in the same thread. Rejecting one skips it, and the next follow-up still comes.",
    ],
    ai: [],
    noAi: "No AI on this page: people decide. The emails were written by the drafting agent (see each campaign's page for how).",
    problems: [
      {
        if: "Approve is greyed out",
        then: "A send check is red, for example a risky email or a person who needs consent. Reject the email with the right reason.",
      },
      {
        if: "“Keep the last line as it is”",
        then: "Your edit changed or removed the opt-out line at the bottom. Put it back exactly as it was.",
      },
      {
        if: "The queue is empty",
        then: "Press Write first emails on a campaign. Drafts arrive within two minutes and the menu shows how many are waiting.",
      },
    ],
    data: "live",
  },

  inbox: {
    title: "Inbox",
    purpose:
      "See what came back from brands and sort the replies. Bounces, out-of-office answers and opt-outs are handled by fixed rules.",
    who: { roles: ["reviewer", "growth_manager", "admin"], when: "Twice a day, morning and afternoon" },
    steps: [
      "Open To sort. Each reply shows what they wrote; “The email we sent” shows what they answered.",
      "Press Answer in Gmail to reply from the same conversation. Answer Interested replies the same day.",
      "Sort every reply: Interested, Later, Not interested, Wrong person or Opt out. Not interested closes the lead; Opt out blocks the address.",
      "Any reply stops that brand's emails at once, so nobody gets a follow-up after answering.",
      "Check Handled automatically now and then: bounces (the address is marked not working), out-of-office answers (emails carry on) and opt-outs (the address is blocked).",
      "If someone is upset, reply politely, apologise once, and confirm they will not hear from us again.",
    ],
    ai: [
      {
        task: "Sorts each reply and suggests an answer",
        role: "fast",
        data: "personal",
        detail:
          "Replies hold people's details, so they never go to the free AI. This waits for the paid Claude API, after the first payment.",
        plannedIn: "after the first payment",
      },
    ],
    noAi: "No AI reads replies. Fixed rules catch bounces, out-of-office answers and requests to stop; people sort the rest.",
    problems: [
      { if: "A reply is sorted wrongly", then: "Press the right label. The change is recorded." },
      {
        if: "A normal reply was treated as an opt-out",
        then: "Sort it as it should be. The address stays blocked until an admin removes it from the do-not-contact list.",
      },
      {
        if: "Someone asks how we got their email",
        then: "Tell them where it came from (the import note on the lead, for example their company website) and offer to delete it.",
      },
      {
        if: "No replies arrive",
        then: "Check Settings › Mailboxes: the mailbox must be connected with permission to read email, and the workers running.",
      },
    ],
    data: "live",
  },

  leads: {
    title: "Leads",
    purpose: "Every brand the system has found, with how well it fits each of our three offers.",
    who: {
      roles: ["growth_manager", "admin", "reviewer", "viewer"],
      when: "When planning a campaign, or checking quality",
    },
    steps: [
      "Filter by country, offer, tier or status, or type part of a name, website, city or category.",
      "Sort by best fit to see the strongest brands first.",
      "Open a brand to see its research, signals, people and why it scored what it did (Company 360).",
      "Tick brands and press Assign to me for the ones you will follow up yourself.",
      "If a brand must never be emailed (an existing client, a competitor, a complaint), tick it and press Do not contact.",
      "Export CSV gives the list as a spreadsheet, without anyone's contact details. Every export is recorded.",
    ],
    ai: [
      {
        task: "Researches each brand",
        role: "bulk",
        data: "public",
        detail:
          "Reads the brand's home, about and product pages (emails and phone numbers removed first) and writes a short summary and up to six findings, each linked to the page it came from.",
      },
      {
        task: "Scores fit for each offer",
        role: "bulk",
        data: "public",
        detail:
          "Scores each offer from 0 to 100 with reasons, from the research and the store facts. The ideal customer rules set a ceiling the AI cannot go over; with no AI key, the rules alone decide.",
      },
    ],
    problems: [
      {
        if: "A score looks wrong",
        then: "Open the brand and read the reasons. If the rules are the problem, change them in Services and ICPs.",
      },
      {
        if: "A brand shows “Not scored yet”",
        then: "Its website has not been read yet, or research is still running. Scores usually appear within the hour.",
      },
      {
        if: "A brand you like is tier C",
        then: "Open it and read “Why these scores”. Usually a rule rules it out: change the rule in Services and ICPs if it is wrong, and the brand is scored again within about 10 minutes.",
      },
      { if: "You cannot tick brands or export", then: "Only admins and growth managers can change leads." },
      {
        if: "You marked the wrong brand do not contact",
        then: "Tell the admin. Removing a brand from the list is admin-only and not built yet.",
      },
    ],
    data: "live",
  },

  company: {
    title: "Company 360",
    purpose: "Everything we know about one brand: research, buying signals, people, scores and history.",
    who: {
      roles: ["growth_manager", "reviewer", "admin", "viewer"],
      when: "Before approving a draft or answering a reply",
    },
    steps: [
      "Read the research summary, then the fit scores and the reasons under them.",
      "Check the signals: each has a date and a source link. Open at least one.",
      "Check the people: verified email, and the reason we may contact them (lawful basis).",
      "Read the store profile. The crawler fills it in from the brand's public website; press Check website now if it looks out of date.",
      "Press Assign to me if you will handle this brand, or Do not contact if it must never be emailed.",
      "Read the timeline to see what has already happened.",
    ],
    noAi: "The store profile and the signals marked from the website come from the crawler: fixed rules, not AI.",
    ai: [
      {
        task: "Writes the research summary",
        role: "bulk",
        data: "public",
        detail:
          "Reads the brand's public pages, with emails and phone numbers removed, and writes the summary and findings. A finding that does not cite a page it read is thrown away.",
      },
      {
        task: "Scores fit for each offer",
        role: "bulk",
        data: "public",
        detail: "Scores each offer from 0 to 100 within the ideal customer rules and explains each score.",
      },
    ],
    problems: [
      {
        if: "A contact says “Blocked: consent required”",
        then: "Do not contact them. UK rules need consent for that person.",
      },
      { if: "Emails show as k•••@brand.example", then: "Viewers see emails hidden. Ask an admin if you need one." },
      {
        if: "The website check says “Left alone”",
        then: "The site asks bots not to read it, so we respect that. Fill the facts in by hand or by import.",
      },
    ],
    data: "live",
  },

  pipeline: {
    title: "Pipeline",
    purpose: "Brands that replied with interest, from first meeting to signed project.",
    who: { roles: ["growth_manager", "admin"], when: "Weekly review, and after every call" },
    steps: [
      "After each call, move the card to its new stage.",
      "Add the expected value and the next step with a date.",
      "Close cards as Won or Lost, with the reason. Reasons improve targeting.",
    ],
    ai: [],
    noAi: "No AI on this page. People move every card.",
    data: "sample",
  },

  campaigns: {
    title: "Campaigns",
    purpose: "One campaign is one offer, sent to a chosen group of brands, with a set sequence of emails.",
    who: { roles: ["growth_manager", "admin"], when: "Weekly" },
    steps: [
      "Open a campaign to see its plan, its sequence and who is on the list.",
      "Start a new one with New campaign. It is created as a draft: nothing is sent.",
      "A brand is in one open campaign at a time, so two campaigns never email the same brand.",
      "Sending numbers (sent, replies, bounces) appear once sending is switched on.",
    ],
    ai: [],
    noAi: "No AI on this page. The strategist plans each campaign on its own page; drafting writes the emails.",
    data: "live",
  },

  newCampaign: {
    title: "New campaign",
    purpose: "Set up who to reach, with which offer, and the sequence of emails.",
    who: { roles: ["growth_manager", "admin"], when: "When starting a new offer, country or kind of brand" },
    steps: [
      "Pick the offer.",
      "Pick the countries and tiers, and optionally an ideal customer profile and categories. The panel on the right counts the brands and says why others are left out.",
      "Check the sequence: usually a first email and two follow-ups, 4 and 9 days later.",
      "Name it and set the daily limit. Keep it at 15 or less while sending from xyratek.in.",
      "Create the draft. The strategist then suggests a plan on the campaign's page within a minute.",
    ],
    ai: [],
    noAi: "No AI on this page. The count comes from the scores and fixed rules; the strategist starts after you create the draft.",
    problems: [
      {
        if: "Very few brands",
        then: "Add tier B, more countries or categories, or import and score more brands first.",
      },
      {
        if: "Many “no contact we may email”",
        then: "Those brands have no usable email, or are UK sole traders who need consent. Add contacts in Import leads.",
      },
      {
        if: "Many “already planned in another campaign”",
        then: "Each brand is in one open campaign at a time. Delete or finish the other draft first.",
      },
    ],
    data: "live",
  },

  campaign: {
    title: "Campaign",
    purpose:
      "One campaign: the strategist's plan, the sequence, who is on the list in contact order, the emails, and starting or pausing it.",
    who: { roles: ["growth_manager", "admin"], when: "While setting a campaign up, and daily while it runs" },
    steps: [
      "Read the strategist's summary and warnings.",
      "Compare its suggested sequence with yours; press Use this sequence to take it, or Edit to change your own.",
      "Read “What to lead with” for the top brands. Remove any brand that should not be contacted; it stays out after a refresh.",
      "Press Refresh audience after new brands are scored; Ask again for a new plan.",
      "Press Write first emails. The drafting agent writes about two days of first emails and keeps that many ready.",
      "When the first emails are approved, the country is confirmed and a mailbox is connected, press Start campaign. Approved emails then go out one at a time in sending hours; Pause campaign stops them at once.",
      "Open each email to read it, see the findings it is based on, and anything to check. Approving happens in the Review queue; nothing is sent from this page.",
      "Send checks shows what the compliance gate says about approved emails: ready, waiting (for example the campaign is not started or the country not confirmed) or blocked, with the reasons.",
      "Follow-ups are written about a day before each is due (for example day 4 and day 9 after the first email) and wait in the Review queue. They go from the same mailbox, in the same Gmail thread. A reply, bounce or opt-out cancels the rest.",
      "To stop one brand's follow-ups by hand (for example they called you), tick it and press Remove selected. Put it back to carry on.",
    ],
    ai: [
      {
        task: "Plans the campaign: summary, suggested sequence, an angle per top brand, warnings",
        role: "bulk",
        data: "public",
        detail:
          "Sees the offer, the profile rules and the top 25 brands' public facts. Never names, emails or phone numbers. Without an AI key it uses fixed rules and each brand's top fit reason.",
      },
      {
        task: "Writes each first email as a template, from the brand's findings",
        role: "bulk",
        data: "public",
        detail:
          "Sees the brand's findings, research summary and the offer; never who the email is for. It writes {first_name} and code fills in the name. A draft with a number not in the findings, a link, or no cited finding is set aside for a plain template. Without an AI key every email uses the template.",
      },
      {
        task: "Writes each follow-up, with a finding the earlier emails did not use",
        role: "bulk",
        data: "public",
        detail:
          "Sees the same brand facts plus our earlier email templates (with {first_name}, never the name). The subject stays “Re:” and the first email's subject. The same checks apply; without an AI key a short plain follow-up is used, and the last one says politely that we won't write again.",
      },
    ],
    problems: [
      {
        if: "“Not written: no contact we may email”",
        then: "Add a contact with a work email in Import leads, then remove the brand and put it back.",
      },
      {
        if: "Many emails say “Plain template”",
        then: "No AI key is set, or the AI drafts failed the checks (each email says why). Templates are safe to send but less personal.",
      },
      {
        if: "“Strategist working” for more than a few minutes",
        then: "The workers are not running. Check that pnpm dev is running, then look at the Agent console.",
      },
      {
        if: "“Planned by fixed rules”",
        then: "No AI key is set yet. The plan still works; add a free Gemini key for written angles.",
      },
      {
        if: "A follow-up says “Cancelled: the brand replied…”",
        then: "That is meant to happen: the brand answered, so the rest of its emails stopped. Find the reply in the Inbox.",
      },
      {
        if: "An approved follow-up says “Not due yet”",
        then: "It waits for its day (counted from when the first email went out) and goes out by itself in sending hours.",
      },
    ],
    data: "live",
  },

  content: {
    title: "Content studio",
    purpose: "LinkedIn posts, proposals and briefs written from our service sheets and results.",
    who: { roles: ["growth_manager", "admin"], when: "Weekly" },
    steps: [
      "Pick what you need: a post, a proposal or a brief.",
      "Read the draft and check every claim is true for our work.",
      "Edit it into your own voice, then copy it out to publish. Nothing is published from here.",
    ],
    ai: [
      {
        task: "Drafts posts, proposals and briefs",
        role: "bulk",
        data: "public",
        detail:
          "Writes from the service pitch, proof points and anonymous campaign results. Never sees prospects' details.",
        plannedIn: "after launch",
      },
    ],
    problems: [{ if: "A draft names a client", then: "Remove the name unless the client has agreed in writing." }],
    data: "sample",
  },

  analytics: {
    title: "Analytics",
    purpose: "Whether outreach is working: sends, replies, meetings and cost, by offer and country.",
    who: { roles: ["admin", "growth_manager"], when: "Weekly" },
    steps: [
      "Compare reply rates by offer and country. At the start, 0.5–1% positive replies is a realistic target.",
      "Check cost per meeting against the budget.",
      "Share one finding at the weekly meeting, and decide one change.",
    ],
    ai: [],
    noAi: "No AI on this page. It adds up what happened.",
    data: "sample",
  },

  agents: {
    title: "Agent console",
    purpose: "What each agent did, what went wrong, and what AI has cost this month.",
    who: { roles: ["admin", "growth_manager"], when: "A daily glance, and whenever something looks wrong" },
    steps: [
      "Look at each agent's card. “To look at” means something went wrong in the last 7 days.",
      "Tick Only problems to see just those runs, with the brand and what happened.",
      "Website could not be reached: usually the site is down or the address is wrong. Check the brand's website in a browser.",
      "Research waiting: add a free Gemini key, or the month's AI limit is reached.",
      "Check AI spend against the limit. On free Gemini it stays at $0.",
    ],
    ai: [],
    noAi: "This page shows the agents' work; it does none itself. Each run names the AI model used, or says rules only.",
    problems: [
      {
        if: "No runs at all",
        then: "The workers are not running, or no brands have been imported. Check that pnpm dev is running.",
      },
      { if: "Many “could not be reached”", then: "The PC may be offline, or the imported websites are wrong." },
    ],
    data: "live",
  },

  services: {
    title: "Services and ICPs",
    purpose: "What we sell and who we sell it to. The agents read this page to choose brands and the proof to cite.",
    who: { roles: ["admin", "growth_manager"], when: "When an offer changes, or results show the wrong brands" },
    steps: [
      "Read each lead offer's ideal customer rules.",
      "To change who is targeted, press Edit ICP and change the rules.",
      "Press Check matches to see how many brands fit before you save.",
      "Save. The next agent run uses the new rules.",
      "Keep proof points true and checkable: drafts quote them as facts.",
    ],
    ai: [],
    noAi: "No AI on this page. Check matches compares the rules with the brands; it is plain logic, not AI.",
    problems: [
      {
        if: "Check matches finds 0 brands",
        then: "A rule is too strict. Read the “Left out by one rule” list to see which one.",
      },
      { if: "You cannot see the Edit buttons", then: "Only admins and growth managers can change this page." },
    ],
    data: "live",
  },

  import: {
    title: "Import leads",
    purpose: "Bring in brands and contacts from a spreadsheet, without adding anything twice.",
    who: { roles: ["growth_manager", "admin"], when: "When you have a new list" },
    steps: [
      "Save your sheet as CSV (Excel or Google Sheets: File, then Download or Save as, then CSV). Download a template if unsure of the columns.",
      "Choose the file and say where the list came from. This is saved with every contact.",
      "Pick a country for rows without one, or leave it empty to skip them.",
      "Tick the UK box only if every UK contact works for a limited company, at their work email.",
      "Press Check the file. Fix any column the guess got wrong.",
      "Read the skipped rows and their reasons, then press Import.",
    ],
    ai: [],
    noAi: "No AI on this page. Matching, checks and the lawful basis are fixed rules.",
    problems: [
      {
        if: "Many rows say “Already in the system”",
        then: "That is fine: existing brands are not added twice; only their blank details are filled in.",
      },
      {
        if: "Rows are skipped for “No website”",
        then: "Add the brand's website to the sheet and import that file again.",
      },
      {
        if: "UK contacts show as blocked",
        then: "They are saved but never emailed until consent is recorded. Tick the UK box only when you are sure.",
      },
      { if: "The file is too big", then: "Split it into files of up to 5,000 rows." },
    ],
    data: "live",
  },

  settings: {
    title: "Settings",
    purpose:
      "Team and roles, sending mailboxes, compliance rules, opt-outs, spending limits and the record of every change.",
    who: { roles: ["admin"], when: "When someone joins or leaves, or a limit needs changing" },
    steps: [
      "Invite teammates with their Google account email and the right role.",
      "Remove people the day they leave.",
      "Mailboxes: an admin presses Connect Gmail and signs in as the sending address. Keep the daily limit at 15 or less while sending from xyratek.in.",
      "After connecting, press Send a test email: it goes only to that mailbox itself, within a minute. If it arrives in the mailbox's inbox, sending works. No brand gets anything.",
      "Check the spending limits each month.",
      "Country rules: after the privacy review, an admin confirms each country, with a note saying who checked it. Nothing is sent to a country before that.",
      "The switch at the top of every page pauses all sending at once (admins and growth managers).",
      "Use the audit log to see who changed what.",
    ],
    ai: [],
    noAi: "No AI on this page.",
    data: "partly",
    liveNote:
      "Team and roles, Mailboxes, Country rules and the Audit log are live; the do-not-contact list and Budgets still show sample data.",
  },
};
