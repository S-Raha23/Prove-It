// Server side: finds the title, headings and main text in a page's HTML. Nothing in the page is run.
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { countWords, type Heading, type WebPage } from "./page.ts";
import { PageError } from "./safe-fetch.ts";

type Node = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;

export const MIN_TEXT = 1_000;
export const MAX_TEXT = 45_000;
const MAX_SECTIONS = 24;
export const TOO_LITTLE = "This page doesn't expose enough text to read. Try an article, a docs page or its GitHub repo.";

const isElement = (n: Node): n is Element => "tagName" in n;
const attr = (e: Element, name: string) => e.attrs.find((a) => a.name === name)?.value ?? "";
const children = (e: Element): Node[] => e.childNodes;

const SKIP = new Set("script style noscript template svg math nav footer aside form button select textarea iframe object canvas video audio dialog menu head".split(" "));
const SKIP_ROLE = /^(navigation|contentinfo|complementary|search|dialog|alertdialog|menu|menubar|toolbar|banner)$/;
/** Links beside headings, and lists of references: common on wikis and docs sites. */
const SKIP_CLASS = /(^|\s)(headerlink|mw-editsection|anchorjs-link|hash-link|navbox|reflist|mw-references-wrap|toc|sr-only|visually-hidden)(\s|$)/;
const BLOCK = new Set("address article blockquote br caption center dd details div dl dt fieldset figcaption figure h1 h2 h3 h4 h5 h6 header hr li main ol p pre section summary table tbody tfoot thead tr ul".split(" "));
const REFERENCE = /^(references?|notes?|notes and references|citations?|sources|external links|see also|further reading|bibliography|footnotes|(table of )?contents|on this page|related( (articles?|posts?|pages?|topics?|reading))?|comments?|share( this)?|newsletter|subscribe|acknowledge?ments?|credits|feedback|what'?s next|next steps|about the authors?)$/i;

/** Labels on boxes that some docs tools mark up as headings. */
const LABEL = /^(note|warning|caution|tip|info|important|danger)s?\s*:?$/i;

function skipped(e: Element): boolean {
  return SKIP.has(e.tagName) || SKIP_ROLE.test(attr(e, "role")) || SKIP_CLASS.test(attr(e, "class")) || e.attrs.some((a) => a.name === "hidden") || attr(e, "aria-hidden") === "true" || /display\s*:\s*none/i.test(attr(e, "style"));
}

function find(nodes: Node[], test: (e: Element) => boolean, found: Element[] = []): Element[] {
  for (const n of nodes) {
    if (!isElement(n)) continue;
    if (test(n)) found.push(n);
    find(children(n), test, found);
  }
  return found;
}

/** Text as a reader sees it, with a line break around every block. */
function textOf(n: Node): string {
  if (n.nodeName === "#text") return (n as DefaultTreeAdapterTypes.TextNode).value.replace(/\s+/g, " ");
  if (!isElement(n) || skipped(n)) return "";
  const inside = children(n).map(textOf).join("");
  return BLOCK.has(n.tagName) ? `\n${inside}\n` : /^t[dh]$/.test(n.tagName) ? `${inside} ` : inside;
}
const tidy = (s: string) => s.replace(/[\u200B\uFEFF\u00AD]/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");

type Part = { depth: number; title: string; anchor: string; text: string };

/** Splits the main text at its headings, in reading order. */
function split(root: Element): Part[] {
  const parts: Part[] = [{ depth: 0, title: "", anchor: "", text: "" }];
  const walk = (n: Node, wrapper: string) => {
    if (!isElement(n) || skipped(n)) {
      parts[parts.length - 1].text += textOf(n);
      return;
    }
    const depth = Number(/^h([1-6])$/.exec(n.tagName)?.[1] ?? 0);
    if (depth) {
      const title = tidy(textOf(n)).replace(/\n/g, " ").replace(/\s*[¶#§]$/, "").slice(0, 160);
      if (LABEL.test(title)) parts[parts.length - 1].text += `\n${title}\n`;
      else if (title) parts.push({ depth, title, anchor: attr(n, "id") || find(children(n), (e) => attr(e, "id") !== "").map((e) => attr(e, "id"))[0] || wrapper, text: "" });
      return;
    }
    const block = BLOCK.has(n.tagName);
    if (block) parts[parts.length - 1].text += "\n";
    // Many docs tools put the id on the section around the heading.
    const firstElement = children(n).find((c) => isElement(c) && !skipped(c));
    for (const c of children(n)) walk(c, c === firstElement ? attr(n, "id") || wrapper : "");
    if (block) parts[parts.length - 1].text += "\n";
    else if (/^t[dh]$/.test(n.tagName)) parts[parts.length - 1].text += " ";
  };
  walk(root, "");
  return parts.map((p) => ({ ...p, text: tidy(p.text) }));
}

const sizeOf = (parts: Part[]) => parts.reduce((n, p) => n + p.text.length, 0);

export function readPage(url: string, html: string): WebPage {
  const top = parse(html).childNodes as Node[];
  const body = find(top, (e) => e.tagName === "body")[0];
  if (!body) throw new PageError(TOO_LITTLE);
  // The page's own markup for its main part, if that really holds the text.
  const candidates = [
    ...find(children(body), (e) => e.tagName === "main" || attr(e, "role") === "main"),
    ...find(children(body), (e) => e.tagName === "article").sort((a, b) => textOf(b).length - textOf(a).length).slice(0, 1),
  ];
  const root = candidates.find((e) => sizeOf(split(e)) >= MIN_TEXT) ?? body;
  let parts = split(root);

  const meta = tidy(find(top, (e) => e.tagName === "title").slice(0, 1).flatMap(children).map(textOf).join("")).replace(/\n/g, " ");
  const h1 = parts.findIndex((p) => p.depth === 1);
  // Whatever stands before the page's title is rarely part of it.
  if (h1 > 0 && sizeOf(parts.slice(0, h1)) * 4 < sizeOf(parts)) parts = parts.slice(h1);
  const single = parts.filter((p) => p.depth === 1).length === 1;
  const own = single ? parts.find((p) => p.depth === 1)!.title : "";
  // An article body often leaves its title outside, in a header.
  const outside = own || find(children(body), (e) => e.tagName === "h1").map((e) => tidy(textOf(e)).replace(/\n/g, " ")).filter(Boolean)[0];
  const title = (outside || meta || new URL(url).hostname).slice(0, 200);

  const depths = [1, 2, 3, 4, 5, 6];
  const cut = depths.find((d) => parts.filter((p) => p.depth === d).length > 1) ?? depths.find((d) => d > 1 && parts.some((p) => p.depth === d)) ?? 7;

  type Section = { head: Part; subs: Part[] };
  const intro: Section = { head: { depth: 0, title: "Introduction", anchor: "", text: "" }, subs: [] };
  const sections: Section[] = [];
  const left: string[] = [];
  for (const p of parts) {
    const isTitle = p.depth === 0 || (single && p.depth === 1);
    if (isTitle && !sections.length) {
      intro.head.text = [intro.head.text, p.text].filter(Boolean).join("\n");
      intro.head.anchor ||= p.anchor;
    } else if (p.depth <= cut || !sections.length) sections.push({ head: p, subs: [] });
    else sections[sections.length - 1].subs.push(p);
  }
  const words = (s: Section) => [s.head, ...s.subs].reduce((n, p) => n + countWords(p.text), 0);
  let kept = sections.filter((s) => {
    const keep = !REFERENCE.test(s.head.title) && words(s) >= 15;
    if (!keep) left.push(s.head.title);
    return keep;
  });
  // A heading with nothing under it, such as a label, adds only noise.
  for (const s of kept) s.subs = s.subs.filter((p, i) => !REFERENCE.test(p.title) && (p.text || (s.subs[i + 1]?.depth ?? 0) > p.depth));
  if (kept.some((s) => /^introduction$/i.test(s.head.title))) intro.head.title = "Opening";
  if (kept.length > MAX_SECTIONS) {
    const longest = new Set([...kept].sort((a, b) => words(b) - words(a)).slice(0, MAX_SECTIONS));
    left.push(...kept.filter((s) => !longest.has(s)).map((s) => s.head.title));
    kept = kept.filter((s) => longest.has(s));
  }
  if (words(intro) >= 15 || !kept.length) kept.unshift(intro);

  const headings: Heading[] = kept.flatMap((s, i) => {
    const id = String(s === intro ? 0 : i + (kept[0] === intro ? 0 : 1));
    // Nesting follows the page, without gaps where it skips a level.
    const levels = [...new Set(s.subs.map((p) => p.depth))].sort();
    const count: number[] = [];
    return [s.head, ...s.subs].map((p, n) => {
      const level = n ? Math.min(levels.indexOf(p.depth), count.length) + 1 : 0;
      if (n) count.splice(level - 1, count.length, (count[level - 1] ?? 0) + 1);
      return { id: [id, ...count].join("."), title: p.title, level, anchor: p.anchor, words: countWords(p.text), text: p.text };
    });
  });
  if (headings.reduce((n, h) => n + h.text.length, 0) < MIN_TEXT) throw new PageError(TOO_LITTLE);
  const total = headings.reduce((n, h) => n + h.words, 0);
  share(headings);
  return { url, title, headings, words: total, read: headings.reduce((n, h) => n + countWords(h.text), 0), left: left.slice(0, 60) };
}

/** Shortens the longest texts until everything fits. Short ones stay whole. */
function share(headings: Heading[]) {
  let room = MAX_TEXT;
  const queue = [...headings].sort((a, b) => a.text.length - b.text.length);
  queue.forEach((h, i) => {
    const most = Math.floor(room / (queue.length - i));
    if (h.text.length > most) h.text = h.text.slice(0, most).replace(/\s+\S*$/, "");
    room -= h.text.length;
  });
}
