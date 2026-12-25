import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { TOO_LITTLE, MAX_TEXT, readPage } from "../lib/extract.ts";
import { MAX_BYTES, checkLink, fetchPage, isPublicAddress, safeLookup } from "../lib/safe-fetch.ts";
import { checkDraft, copiesPage, findQuote, isOnPage, pageComponents, pageLink, pickDrafts, plainDrafts } from "../lib/page.ts";

test("only public addresses are allowed", () => {
  for (const a of ["127.0.0.1", "127.9.9.9", "0.0.0.0", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.100.100.200", "168.63.129.16", "198.18.0.1", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fe80::1%eth0", "fc00::1", "fd00:ec2::254", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2001:db8::1", "ff02::1", "nonsense"])
    assert.equal(isPublicAddress(a), false, a);
  for (const a of ["8.8.8.8", "172.32.0.1", "93.184.216.34", "2606:4700::6810:84e5"]) assert.equal(isPublicAddress(a), true, a);
});

test("refuses links that aren't public https pages, however they are written", () => {
  for (const l of ["http://localhost", "http://169.254.169.254", "https://localhost/", "https://LOCALHOST.:443/", "localhost:3000", "https://a.localhost", "https://127.1", "https://2130706433/", "https://0x7f.0.0.1/", "https://017700000001/", "https://[::1]/", "https://[::ffff:169.254.169.254]/", "https://169.254.169.254/latest/meta-data/", "https://metadata.google.internal/", "https://10.0.0.8", "https://printer.local"])
    assert.throws(() => checkLink(l), /only read public web pages/, l);
  for (const l of ["http://example.com", "HTTP://example.com/a"]) assert.throws(() => checkLink(l), /Only https/, l);
  for (const l of ["", "file:///etc/passwd", "ftp://example.com", "javascript:alert(1)", "https://intranethost/", "data:text/html,hi"]) assert.throws(() => checkLink(l), /look like a link/, l);
  for (const l of ["https://example.com:8443/", "example.com:22", "https://user:pw@example.com/"]) assert.throws(() => checkLink(l), /port, user name/, l);
  assert.equal(checkLink(" example.com/a?b=1#c ").href, "https://example.com/a?b=1");
});

const look = (found, options = {}) => new Promise((resolve) => safeLookup((_h, _o, done) => done(null, found))("x.com", options, (error, address) => resolve(error?.message ?? address)));
test("checks what DNS returns, and connects only to that", async () => {
  assert.match(await look([{ address: "169.254.169.254", family: 4 }]), /only read public/);
  assert.match(await look([{ address: "8.8.8.8", family: 4 }, { address: "::1", family: 6 }], { all: true }), /only read public/);
  assert.equal(await look([{ address: "8.8.8.8", family: 4 }]), "8.8.8.8");
  assert.deepEqual(await look([{ address: "8.8.8.8", family: 4 }], { all: true }), [{ address: "8.8.8.8", family: 4 }]);
  assert.match(await look([]), /couldn't find that site/);
});

const reply = (status, headers = {}, body = "") => ({ status, headers, body: Readable.from([Buffer.from(body)]) });
const html = { "content-type": "text/html; charset=utf-8" };
/** Answers from a list of pages, and remembers what was asked for. */
const site = (pages) => {
  const asked = [];
  return { asked, via: async (url) => (asked.push(url.href), pages[url.href] ?? reply(404)) };
};
const to = (location) => reply(302, { location });

test("checks every redirect and follows at most three", async () => {
  for (const bad of ["https://169.254.169.254/", "https://localhost/", "//127.0.0.1/x"]) {
    const s = site({ "https://a.com/": to(bad) });
    await assert.rejects(fetchPage("a.com", s.via), /only read public/, bad);
    assert.equal(s.asked.length, 1, "never asks for it");
  }
  await assert.rejects(fetchPage("a.com", site({ "https://a.com/": to("http://b.com/") }).via), /Only https/);
  const chain = (n) => site(Object.fromEntries([...Array.from({ length: n }, (_, i) => [`https://a.com/${i}`, to(`/${i + 1}`)]), [`https://a.com/${n}`, reply(200, html, "hi")]]));
  assert.deepEqual(await fetchPage("https://a.com/0", chain(3).via), { url: "https://a.com/3", html: "hi" });
  const four = chain(4);
  await assert.rejects(fetchPage("https://a.com/0", four.via), /too many times/);
  assert.equal(four.asked.length, 4);
});

test("keeps to HTML, 1 MB and the time limit", async () => {
  const one = (r) => fetchPage("a.com", async () => r);
  await assert.rejects(one(reply(200, { "content-type": "application/pdf" })), /isn't a web page/);
  await assert.rejects(one(reply(200, {})), /isn't a web page/);
  await assert.rejects(one(reply(403, html)), /refused/);
  await assert.rejects(one(reply(200, { ...html, "content-length": String(MAX_BYTES + 1) })), /over 1 MB/);
  await assert.rejects(one(reply(200, html, "x".repeat(MAX_BYTES + 1))), /over 1 MB/);
  const bomb = gzipSync("x".repeat(20 * MAX_BYTES));
  assert.ok(bomb.length < MAX_BYTES);
  await assert.rejects(one({ status: 200, headers: { ...html, "content-encoding": "gzip" }, body: Readable.from([bomb]) }), /over 1 MB/);
  assert.equal((await one({ status: 200, headers: { "content-type": "text/html; charset=iso-8859-1", "content-encoding": "gzip" }, body: Readable.from([gzipSync(Buffer.from([0xe9]))]) })).html, "é");
  const slow = new Readable({ read() {} });
  await assert.rejects(fetchPage("a.com", async () => ({ status: 200, headers: html, body: slow }), 50), /too long/);
});

const filler = (n, word = "word") => Array.from({ length: n }, (_, i) => `${word}${i}`).join(" ");
const doc = `<!doctype html><title>Site title</title><nav><h2>Menu</h2>secretnav</nav><main>
<h1 id="top">Queues<a class="headerlink" href="#top">¶</a></h1><p>${filler(60, "intro")}</p>
<section id="why"><h2>Why queues</h2><p>A queue lets the sender carry on &mdash; even when the reader&rsquo;s   <b>slow</b>.</p><p>${filler(80, "a")}</p>
<h4>Bursts</h4><p>${filler(80, "b")}</p></section><script>secretscript</script><noscript>secretnoscript</noscript><div hidden>secrethidden</div>
<h2><span id="how">How</span></h2><p>${filler(90, "c")}</p><h2>References</h2><p>${filler(50, "ref")}</p></main><footer>secretfooter</footer>`;

test("reads the title, headings and main text", () => {
  const page = readPage("https://a.com/q", doc);
  assert.equal(page.title, "Queues");
  assert.deepEqual(page.headings.map((h) => [h.id, h.title, h.level, h.anchor]), [["0", "Introduction", 0, "top"], ["1", "Why queues", 0, "why"], ["1.1", "Bursts", 1, ""], ["2", "How", 0, "how"]]);
  assert.deepEqual(page.left, ["References"]);
  assert.ok(!JSON.stringify(page).includes("secret"));
  assert.deepEqual(pageComponents(page).map((c) => [c.id, c.files]), [["0", []], ["1", ["1.1"]], ["2", []]]);
  const long = readPage("https://a.com/", `<h1>T</h1><h2>A</h2><p>${filler(9_000)}</p><h2>B</h2><p>${filler(300)}</p>`);
  assert.ok(long.headings.reduce((n, h) => n + h.text.length, 0) <= MAX_TEXT && long.read < long.words);
  assert.equal(long.headings.at(-1).words, 300, "a short section stays whole");
  const nested = readPage("https://a.com/", `<h1>T</h1><p>${filler(200)}</p><h2>Introduction</h2><p>${filler(99)}</p><h4>x</h4>a<h5>y</h5>b<h4>label</h4><h4>z</h4>c<h2>B</h2><p>${filler(99)}</p>`);
  assert.deepEqual(nested.headings.map((h) => [h.id, h.title]), [["0", "Opening"], ["1", "Introduction"], ["1.1", "x"], ["1.1.1", "y"], ["1.2", "z"], ["2", "B"]]);
  assert.throws(() => readPage("https://a.com/", '<title>App</title><div id="root"></div><noscript>You need JavaScript</noscript><script>x</script>'), { message: TOO_LITTLE });
});

test("accepts a quote only if it is on the page and under 15 words", () => {
  const page = readPage("https://a.com/q", doc);
  const [, why] = page.headings;
  assert.equal(findQuote(why.text, "carry on - even when the reader's slow"), "carry on — even when the reader’s slow");
  assert.equal(findQuote(why.text, "carry on even when the reader is slow"), null);
  assert.equal(findQuote(why.text, "the sender carr"), null);
  assert.equal(findQuote("Plants take in water[12][a] and give off oxygen.", "take in water and give off"), "take in water[12][a] and give off");
  assert.ok(findQuote(filler(20), filler(14)));
  assert.equal(findQuote(filler(20), filler(15)), null, "15 words is too many");
  assert.ok(isOnPage(page, { id: "1", quote: "lets the sender carry on" }) && !isOnPage(page, { id: "2", quote: "lets the sender carry on" }));
  assert.equal(pageLink(page, "1", "lets the re-sender"), "https://a.com/q#why:~:text=lets%20the%20re%2Dsender");
  assert.ok(copiesPage(why.text, `Well, ${filler(15, "a")}`) && !copiesPage(why.text, `Well, ${filler(14, "a")}`));
});

test("drops AI questions that fail a check", () => {
  const { headings } = readPage("https://a.com/q", doc);
  const good = { type: "reason", question: "Why can a producer keep working while its consumer lags behind?", answer: "The buffer holds the messages, so the two don't wait for each other.", evidence: ["the sender carry on", "made up words are here"] };
  const kept = checkDraft(headings, good);
  assert.deepEqual(kept.evidence, [{ id: "1", quote: "the sender carry on" }]);
  assert.match(checkDraft(headings, { ...good, evidence: ["made up words are here", "the sender carry on"] }), /not in these parts/);
  assert.match(checkDraft(headings, { ...good, evidence: [filler(15, "a")] }), /too long/);
  assert.match(checkDraft(headings, { ...good, answer: "This section shows that nobody has to wait." }), /about the page/);
  assert.match(checkDraft(headings, { ...good, question: "What does the page say about senders and readers?" }), /wording/);
  assert.match(checkDraft(headings, { ...good, question: "Why does the sender carry on when nobody is reading?" }), /own quote/);
  assert.match(checkDraft(headings, { ...good, answer: filler(20, "a") }), /copies/);
  assert.match(checkDraft(headings, { ...good, type: "trivia" }), /shape/);
  const other = { ...kept, type: "idea", evidence: [{ id: "2", quote: "x" }] };
  assert.deepEqual(pickDrafts([kept, { ...kept }, { ...kept, evidence: [{ id: "1.1", quote: "y" }] }, other], 2), [kept, other]);
});

test("without AI there are still questions with real quotes", () => {
  const page = readPage("https://a.com/q", doc);
  const five = plainDrafts(page, 5);
  assert.equal(five.length, 5);
  assert.equal(new Set(five.map((d) => d.question)).size, 5);
  assert.ok(five.every((d) => d.evidence.every((e) => isOnPage(page, e))));
  assert.equal(plainDrafts(readPage("https://a.com/", `<h1>One</h1><p>${filler(400)}</p>`), 5).length, 3);
});
