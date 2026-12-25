// Server only: fetches one public web page without letting anyone reach our own network.
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

export const MAX_REDIRECTS = 3;
export const MAX_BYTES = 1_000_000;
export const TIMEOUT_MS = 8_000;

/** Its message is written for the reader and safe to show. */
export class PageError extends Error {}

const NOT_PUBLIC = "We can only read public web pages, and that address isn't one.";
const NO_LINK = "That doesn't look like a link to a web page. Try something like https://example.com/article.";
const NOT_HTTPS = "Only https pages can be read. Check that the link starts with https://.";

// ---------- addresses ----------

const v4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
  ["168.63.129.16", 32], // Azure's metadata service has a public-looking address
] as const) v4.addSubnet(net, bits, "ipv4");
// IPv6 is the other way round: only the public range is let in, minus the parts that wrap other addresses.
const v6Public = new BlockList();
v6Public.addSubnet("2000::", 3, "ipv6");
const v6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) v6.addSubnet(net, bits, "ipv6");

export function isPublicAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return !v4.check(address, "ipv4");
  if (kind === 6) return !address.includes("%") && v6Public.check(address, "ipv6") && !v6.check(address, "ipv6");
  return false;
}

/** Checks everything that can be known before asking DNS. */
export function checkLink(link: string, base?: URL): URL {
  const typed = link.trim();
  let url: URL;
  try {
    url = new URL(base || /^[a-z][a-z\d+.-]*:/i.test(typed) && !/^[^/]+:\d/.test(typed) ? typed : `https://${typed}`, base);
  } catch {
    throw new PageError(NO_LINK);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (host && (isIP(host) ? !isPublicAddress(host) : /(^|\.)(localhost|local|internal|intranet|lan|home\.arpa)$/.test(host))) throw new PageError(NOT_PUBLIC);
  if (url.protocol === "http:") throw new PageError(NOT_HTTPS);
  if (url.protocol !== "https:" || (!isIP(host) && !host.includes("."))) throw new PageError(NO_LINK);
  if (url.port || url.username || url.password) throw new PageError("Links with a port, user name or password can't be read. Try the page's plain public link.");
  url.hash = "";
  return url;
}

type Resolve = (host: string, options: { all: true }, done: (error: Error | null, found: LookupAddress[]) => void) => void;

/**
 * DNS and the address check in one step. The connection uses exactly the addresses checked here,
 * so a name can't point somewhere else a moment later.
 */
export const safeLookup = (resolve: Resolve = dnsLookup): LookupFunction => (host, options, done) => {
  resolve(host, { all: true }, (error, found) => {
    if (error || !found.length) return done(new PageError("We couldn't find that site. Check the link."), "", 4);
    // One bad address is enough to refuse: which one gets used isn't ours to choose.
    if (!found.every((a) => isPublicAddress(a.address))) return done(new PageError(NOT_PUBLIC), "", 4);
    if (options.all) done(null, found);
    else done(null, found[0].address, found[0].family);
  });
};

// ---------- the request ----------

export type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: Readable };
export type Get = (url: URL, signal: AbortSignal) => Promise<Reply>;

const get: Get = (url, signal) =>
  new Promise((resolve, reject) => {
    const request = httpsRequest(url, {
      agent: false, // a fresh connection each time, so the check above always runs
      lookup: safeLookup(),
      signal,
      headers: { "user-agent": "Mozilla/5.0 (compatible; PageReader/1.0)", accept: "text/html,application/xhtml+xml", "accept-language": "en,*;q=0.5", "accept-encoding": "gzip, deflate, br" },
    });
    request.on("response", (r) => resolve({ status: r.statusCode ?? 0, headers: r.headers, body: r }));
    request.on("error", reject);
    request.end();
  });

const header = (r: Reply, name: string) => String(r.headers[name] ?? "").trim();

/** Follows redirects itself, so every address on the way is checked. */
export async function fetchPage(link: string, via: Get = get, timeout = TIMEOUT_MS): Promise<{ url: string; html: string }> {
  const signal = AbortSignal.timeout(timeout);
  let url = checkLink(link);
  let open: Reply | null = null;
  try {
    for (let redirects = 0; ; redirects++) {
      const reply = (open = await via(url, signal));
      if (![301, 302, 303, 307, 308].includes(reply.status)) {
        checkReply(reply);
        return { url: url.href, html: decode(await read(reply, signal), header(reply, "content-type")) };
      }
      reply.body.destroy();
      if (redirects === MAX_REDIRECTS) throw new PageError("That link redirects too many times. Try the final address of the page.");
      if (!header(reply, "location")) throw new PageError("That page didn't answer properly. Try another one.");
      url = checkLink(header(reply, "location"), url);
    }
  } catch (e) {
    if (e instanceof PageError) throw e;
    if (signal.aborted) throw new PageError("That page took too long to answer. Try again, or try another one.");
    throw new PageError("We couldn't reach that page. Check the link and try again.");
  } finally {
    open?.body.destroy();
  }
}

function checkReply(reply: Reply) {
  const { status } = reply;
  if (status === 404 || status === 410) throw new PageError("There's no page at that link. Check it and try again.");
  if ([401, 402, 403, 429, 451].includes(status)) throw new PageError("That site refused to let us read the page. Try another page or its GitHub repo.");
  if (status !== 200) throw new PageError(`That site answered with an error (${status}). Try again later, or try another page.`);
  if (!/^(text\/html|application\/xhtml\+xml)\b/i.test(header(reply, "content-type"))) throw new PageError("That link isn't a web page we can read. PDFs, images and other files don't work here.");
  if (Number(header(reply, "content-length")) > MAX_BYTES) throw new PageError(TOO_BIG);
}

const TOO_BIG = "That page is over 1 MB, which is more than we read. Try a shorter one.";

/** Counts bytes after decompression, so a tiny file can't unpack into a huge one. */
async function read(reply: Reply, signal: AbortSignal): Promise<Buffer> {
  const packing = header(reply, "content-encoding").toLowerCase();
  const unpack = { "": null, identity: null, gzip: createGunzip, "x-gzip": createGunzip, deflate: createInflate, br: createBrotliDecompress }[packing];
  if (unpack === undefined) throw new PageError("That page didn't answer properly. Try another one.");
  const stream: Readable = unpack ? reply.body.pipe(unpack()) : reply.body;
  if (unpack) reply.body.on("error", (e) => stream.destroy(e));
  const stop = () => stream.destroy(new Error("timed out"));
  signal.addEventListener("abort", stop, { once: true });
  try {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of stream) {
      size += (part as Buffer).length;
      if (size > MAX_BYTES) throw new PageError(TOO_BIG);
      parts.push(part as Buffer);
    }
    return Buffer.concat(parts);
  } finally {
    signal.removeEventListener("abort", stop);
    stream.destroy();
  }
}

function decode(bytes: Buffer, type: string): string {
  const named = /charset\s*=\s*["']?([\w-]+)/i;
  const charset = named.exec(type)?.[1] ?? named.exec(bytes.subarray(0, 2_048).toString("latin1"))?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
