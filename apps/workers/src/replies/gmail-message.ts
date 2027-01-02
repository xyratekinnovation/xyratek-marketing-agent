// Turning a Gmail API message (format "full") into what the reply reader needs.

export interface GmailPart {
  mimeType?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  internalDate: string;
  payload: GmailPart;
}

export interface Parsed {
  id: string;
  threadId: string;
  receivedAt: Date;
  from: string;
  fromEmail: string;
  subject: string;
  headers: Record<string, string>;
  contentType: string;
  /** Plain text: the text/plain part, or the HTML part with tags removed; reports include their parts. */
  text: string;
}

const decode = (data?: string) => (data ? Buffer.from(data, "base64url").toString("utf8") : "");

function texts(part: GmailPart, out: { plain: string[]; html: string[]; other: string[] }) {
  const type = (part.mimeType ?? "").toLowerCase();
  if (part.parts?.length) for (const p of part.parts) texts(p, out);
  else if (type === "text/plain") out.plain.push(decode(part.body?.data));
  else if (type === "text/html") out.html.push(decode(part.body?.data));
  // Bounce reports carry the original message and delivery status as their own parts.
  else if (type.startsWith("message/") || type === "text/rfc822-headers") out.other.push(decode(part.body?.data));
}

const stripHtml = (html: string) =>
  html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"');

export function parseGmail(m: GmailMessage): Parsed {
  const headers: Record<string, string> = {};
  for (const h of m.payload.headers ?? []) headers[h.name.toLowerCase()] = h.value;
  const out = { plain: [] as string[], html: [] as string[], other: [] as string[] };
  texts(m.payload, out);
  const body = out.plain.length ? out.plain.join("\n") : stripHtml(out.html.join("\n"));
  const from = headers["from"] ?? "";
  const fromEmail = (from.match(/<([^<>]+)>/)?.[1] ?? from).trim().toLowerCase();
  return {
    id: m.id,
    threadId: m.threadId,
    receivedAt: new Date(Number(m.internalDate) || Date.now()),
    from,
    fromEmail,
    subject: headers["subject"] ?? "",
    headers,
    contentType: headers["content-type"] ?? m.payload.mimeType ?? "",
    text: [body, ...out.other].join("\n"),
  };
}
