// Builds the email exactly as it goes out: plain text, UTF-8, one recipient, a Message-ID we choose (so
// replies can be matched in PR 24) and a List-Unsubscribe header that mails a stop request to the sender.
import { randomBytes } from "node:crypto";

export interface MimeInput {
  from: { name: string; email: string };
  to: { name: string; email: string };
  subject: string;
  body: string;
  messageId: string;
  date?: Date;
  /** For a follow-up: the Message-IDs of our earlier emails in the thread, oldest first. */
  references?: string[];
}

/** Header text with no line breaks, so nothing in a name or subject can add a header. */
const oneLine = (v: string) => v.replace(/[\r\n]+/g, " ").trim();
/** RFC 2047 encoded-word when the text is not plain ASCII. */
const encodeWord = (v: string) =>
  /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`;
const address = (p: { name: string; email: string }) => {
  const name = oneLine(p.name).replace(/["\\]/g, "");
  const email = oneLine(p.email);
  if (!/^[^\s<>@"]+@[^\s<>@"]+$/.test(email)) throw new Error("Not an email address.");
  return name ? `${/^[\x20-\x7e]*$/.test(name) ? `"${name}"` : encodeWord(name)} <${email}>` : email;
};

export function newMessageId(fromEmail: string): string {
  return `<${Date.now().toString(36)}.${randomBytes(8).toString("hex")}@${fromEmail.split("@")[1]}>`;
}

export function buildMime(m: MimeInput): string {
  const body = Buffer.from(m.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  return [
    `From: ${address(m.from)}`,
    `To: ${address(m.to)}`,
    `Subject: ${encodeWord(oneLine(m.subject))}`,
    `Date: ${(m.date ?? new Date()).toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: ${oneLine(m.messageId)}`,
    ...(m.references?.length
      ? [`In-Reply-To: ${oneLine(m.references.at(-1)!)}`, `References: ${m.references.map(oneLine).join(" ")}`]
      : []),
    `List-Unsubscribe: <mailto:${oneLine(m.from.email)}?subject=unsubscribe>`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
}
