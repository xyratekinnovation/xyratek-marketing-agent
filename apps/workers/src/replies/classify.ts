// Reading what came back: the new text of a reply (without the quoted email), and what kind it is, by fixed
// rules. No AI sees replies: they hold people's details (AGENTS.md rule 4).

export type Kind = "reply" | "auto_reply" | "bounce" | "opt_out";

export interface Incoming {
  from: string;
  subject: string;
  /** Header names in lower case. */
  headers: Record<string, string>;
  contentType: string;
  text: string;
}

/** The part of a reply the person wrote: everything above the quoted email, signature kept. */
export function newText(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const cut = lines.findIndex(
    (l, i) =>
      /^On .{4,200}wrote:\s*$/.test(l) ||
      // "On Tue, 5 Jan 2027 at 11:30, Kishore <kishore@…> wrote:" split over two lines by Gmail.
      (/^On .{4,200}$/.test(l) && /wrote:\s*$/.test(lines[i + 1] ?? "")) ||
      /^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}/i.test(l) ||
      /^_{10,}$/.test(l) ||
      (/^From: /.test(l) && /^(Sent|Date): /.test(lines[i + 1] ?? "")) ||
      /^>/.test(l),
  );
  return (cut === -1 ? lines : lines.slice(0, cut)).join("\n").trim().slice(0, 20_000);
}

const BOUNCE_FROM = /(mailer-daemon|postmaster|mail delivery (sub)?system)/i;
const BOUNCE_SUBJECT =
  /(delivery status notification \(failure\)|undeliverable|undelivered mail|delivery (has )?failed|mail delivery failed|returned mail|failure notice|address not found)/i;
const AUTO_SUBJECT =
  /^(automatic reply|auto(matic)?[- ]?(reply|response)|out of (the )?office|ooo\b|away from|on leave|vacation|holiday)/i;
const OPT_OUT_WORDS =
  /\b(unsubscribe|remove me|opt[- ]?out|take me off|stop (emailing|contacting|sending|writing)|do not (email|contact|write)|don'?t (email|contact|write)|no more emails?|not interested[,.]? (please )?(remove|stop))\b/i;
/** A short answer that is only "no" or "stop": our opt-out line asks people to reply "no". */
const JUST_NO = /^(no|nope|no,? thanks?|no,? thank you|stop|please stop|not interested)[\s.!]*$/i;

export function classify(m: Incoming): Kind {
  const reportType = /multipart\/report/i.test(m.contentType) && /delivery-status/i.test(m.contentType);
  if (reportType || BOUNCE_FROM.test(m.from) || BOUNCE_SUBJECT.test(m.subject)) return "bounce";
  const auto = m.headers["auto-submitted"];
  if (
    (auto && auto.toLowerCase() !== "no") ||
    m.headers["x-autoreply"] ||
    m.headers["x-autorespond"] ||
    /^(auto_reply|bulk|junk)$/i.test(m.headers["precedence"] ?? "") ||
    AUTO_SUBJECT.test(m.subject.replace(/^(re|fwd?):\s*/i, ""))
  ) {
    return "auto_reply";
  }
  const said = newText(m.text);
  // The List-Unsubscribe header mails us "unsubscribe" as the subject.
  if (/^\s*unsubscribe\s*$/i.test(m.subject) || (JUST_NO.test(said.split("\n")[0]!.trim()) && said.length < 120)) {
    return "opt_out";
  }
  if (OPT_OUT_WORDS.test(said.slice(0, 600))) return "opt_out";
  return "reply";
}

/** Message-IDs (ours) quoted anywhere in a bounce, to find which email it was about. */
export function messageIdsIn(text: string): string[] {
  return [...new Set([...text.matchAll(/<[^<>\s@]+@[^<>\s]+>/g)].map((x) => x[0]))];
}
