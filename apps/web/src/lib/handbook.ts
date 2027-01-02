// The Team handbook: routines by role, and what to do in an emergency. Shown on /help.
import type { Role } from "@/components/account";

export interface Routine {
  role: Role;
  title: string;
  when: string;
  steps: { text: string; page?: string }[];
}

export const ROUTINES: Routine[] = [
  {
    role: "reviewer",
    title: "Reviewer: daily",
    when: "Every working day, before 11:00, about 20 minutes",
    steps: [
      { text: "Open the Review queue.", page: "/review" },
      { text: "For each draft, check every fact against its source, and the person against the brand." },
      { text: "Approve good drafts; edit small problems; reject with a reason when the brand or person is wrong." },
      { text: "When in doubt, leave it unsent and ask the growth manager." },
      { text: "Stop when the queue is empty. Do not approve more than you can check properly." },
    ],
  },
  {
    role: "growth_manager",
    title: "Growth manager: daily",
    when: "Morning and afternoon, 30–45 minutes",
    steps: [
      { text: "Read My work today on the Dashboard.", page: "/" },
      { text: "Answer Interested replies in the Inbox the same day.", page: "/inbox" },
      { text: "Check that the Review queue was cleared; help the reviewer with unclear drafts.", page: "/review" },
      { text: "Glance at bounces on Campaigns. Above 3%: pause that campaign and tell the admin.", page: "/campaigns" },
      { text: "Update the Pipeline after every call.", page: "/pipeline" },
    ],
  },
  {
    role: "growth_manager",
    title: "Growth manager: weekly",
    when: "Monday, 1 hour",
    steps: [
      { text: "Read Analytics: replies and meetings by offer and country.", page: "/analytics" },
      {
        text: "Decide one change: a rule in Services and ICPs, a new proof point, or a new campaign.",
        page: "/services",
      },
      { text: "Use Check matches before saving any rule change." },
      { text: "Share the week's numbers and the one change with the team." },
    ],
  },
  {
    role: "admin",
    title: "Admin: weekly",
    when: "Friday, 30 minutes",
    steps: [
      { text: "Check the Agent console for failed runs and this month's AI spend.", page: "/agents" },
      { text: "Check spending limits and mailbox health in Settings.", page: "/settings" },
      { text: "Remove anyone who left; check everyone's role is still right." },
      {
        text: "On the office PC, run deploy\\office\\status.ps1: everything should say OK, with a backup from last night in Google Drive.",
      },
    ],
  },
  {
    role: "admin",
    title: "Admin: after every merged pull request",
    when: "When the developer says a change is merged, 10 to 20 minutes",
    steps: [
      {
        text: "On the office PC, run deploy\\office\\update.ps1. It gets the change, updates the database and restarts.",
      },
      { text: "Wait for “Running”, then open the dashboard and check the page that changed." },
      {
        text: "If it says “Update failed”, the old version keeps running. Send the last file in deploy\\office\\logs to the developer.",
      },
    ],
  },
  {
    role: "viewer",
    title: "Viewer",
    when: "Whenever you need to know how things are going",
    steps: [
      { text: "Start at the Dashboard and Analytics.", page: "/analytics" },
      { text: "Emails and phone numbers are hidden for viewers. Ask an admin if you need a contact." },
    ],
  },
];

export const EMERGENCIES: { if: string; then: string[] }[] = [
  {
    if: "The dashboard does not open (the office PC restarted, or Docker stopped)",
    then: [
      "Sign in to Windows on the office PC: the system starts by itself a few minutes later.",
      "Still not open after 10 minutes: run deploy\\office\\start.ps1, then status.ps1, and send its output to the admin.",
    ],
  },
  {
    if: "The office PC is broken, stolen or its disk failed",
    then: [
      "Nothing is lost if last night's backup is in Google Drive: the backup passphrase brings it all back.",
      "On another Windows PC, follow “Restoring on a new PC” in docs/office-pc.md (about an hour).",
      "Until then, nothing is sent: the old PC cannot send while it is off.",
    ],
  },
  {
    if: "Emails went out that should not have (wrong brand, wrong text, too many)",
    then: [
      "Press Pause all sending at the top of any page. It stops everything at once.",
      "Tell the admin with the time and an example.",
      "Do not turn sending back on until the admin says so.",
    ],
  },
  {
    if: "Someone complains or asks to be removed",
    then: [
      "Reply politely, apologise once, and confirm they will not be contacted again.",
      "Check their address is on the suppression list in Settings (opt-outs are added automatically).",
    ],
  },
  {
    if: "Bounces suddenly rise, or emails land in spam",
    then: ["Pause the affected campaign.", "Tell the admin; the mailbox may need rest or a fix to its settings."],
  },
  {
    if: "A page shows an error or the AI seems wrong",
    then: ["Take a screenshot with the time.", "Leave affected drafts unsent.", "Send the screenshot to the admin."],
  },
];
