// Fetching other people's websites safely and politely.
// - Only http and https on the normal ports, to public addresses: a domain that points at a private or
//   internal address (localhost, 10.x, 169.254.x, the cloud metadata service…) is refused, checked at
//   connect time so a DNS change between check and connect cannot get round it.
// - Identifies itself, waits at most 15 seconds, reads at most 2 MB, follows at most 3 redirects.
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { isIP } from "node:net";
import { Agent, fetch } from "undici";

export const USER_AGENT = "XyratekBot/1.0 (+https://xyratek.in/bot; business research, respects robots.txt)";
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 3;

export class FetchRefused extends Error {}

/** True for loopback, private, link-local, carrier-grade NAT, multicast and other non-public ranges. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith("ff");
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

function guardedLookup(allowPrivate: boolean) {
  return (hostname: string, options: object, callback: LookupCallback) => {
    dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, []);
      const list = addresses as LookupAddress[];
      const bad = list.find((a) => !allowPrivate && isPrivateAddress(a.address));
      if (bad)
        return callback(Object.assign(new Error(`${hostname} points at a private address`), { code: "EPRIVATE" }), []);
      const opts = options as { all?: boolean };
      if (opts.all) return callback(null, list);
      return callback(null, list[0]!.address, list[0]!.family);
    });
  };
}

export interface FetchResult {
  url: string;
  status: number;
  contentType: string;
  body: string;
  headers: Record<string, string>;
}

export interface Fetcher {
  get(url: string, accept?: "html" | "json" | "text"): Promise<FetchResult>;
}

/** The real fetcher. allowPrivate is for tests against a local server only. */
export function createFetcher(options: { allowPrivate?: boolean } = {}): Fetcher {
  const allowPrivate = options.allowPrivate ?? false;
  const dispatcher = new Agent({
    connect: { lookup: guardedLookup(allowPrivate) as never, timeout: TIMEOUT_MS },
    headersTimeout: TIMEOUT_MS,
    bodyTimeout: TIMEOUT_MS,
  });

  function check(url: URL) {
    if (url.protocol !== "https:" && url.protocol !== "http:")
      throw new FetchRefused(`Only web addresses can be read (${url.protocol})`);
    if (url.port && !["80", "443"].includes(url.port) && !allowPrivate) throw new FetchRefused("Unusual port refused");
    if (url.username || url.password) throw new FetchRefused("Addresses with passwords are refused");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && isPrivateAddress(host) && !allowPrivate) throw new FetchRefused("Private address refused");
  }

  return {
    async get(start, accept = "html") {
      let url = new URL(start);
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        check(url);
        const res = await fetch(url, {
          dispatcher,
          redirect: "manual",
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: {
            "user-agent": USER_AGENT,
            accept:
              accept === "json"
                ? "application/json"
                : accept === "text"
                  ? "text/plain,*/*;q=0.5"
                  : "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
            "accept-language": "en-IN,en;q=0.9",
          },
        });
        if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
          await res.body?.cancel();
          url = new URL(res.headers.get("location")!, url);
          continue;
        }
        const body = await readCapped(res.body);
        const headers: Record<string, string> = {};
        res.headers.forEach((v, k) => (headers[k] = v));
        return {
          url: url.toString(),
          status: res.status,
          contentType: res.headers.get("content-type") ?? "",
          body,
          headers,
        };
      }
      throw new FetchRefused("Too many redirects");
    },
  };
}

async function readCapped(stream: ReadableStream<Uint8Array> | null): Promise<string> {
  if (!stream) return "";
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
