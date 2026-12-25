// The website viva in plain code: the page's shape, its quotes and the checks on AI's questions.
// No network and no AI here, so Node can test it and both sides can use it.
import type { Component } from "./repo.ts";

/** `id` is the number shown on the map, such as "3" or "3.2.1". "0" is the text before the first section. */
export type Heading = { id: string; title: string; /** 0 for a section, more for headings inside one. */ level: number; /** Its id on the page, or "". */ anchor: string; words: number; /** What we read of it, for questions and marking. Never shown. */ text: string };
export type WebPage = { url: string; title: string; headings: Heading[]; words: number; /** Words the questions can draw on. */ read: number; /** Sections left off the map. */ left: string[] };

export const PAGE_TYPES = ["idea", "reason", "consequence"] as const;
export type PageType = (typeof PAGE_TYPES)[number];
export type PageQuote = { id: string; quote: string };
export type PageDraft = { type: PageType; question: string; answer: string; evidence: PageQuote[] };

export const MIN_QUOTE = 4;
export const MAX_QUOTE = 14; // "under 15 words"

export const countWords = (s: string) => s.split(/\s+/).filter(Boolean).length;
export const sectionOf = (id: string) => id.split(".")[0];
/** A section with everything under it. */
export const headingsIn = (page: Pick<WebPage, "headings">, section: string) => page.headings.filter((h) => sectionOf(h.id) === section);

/** Sections take the place of components, and the headings inside them the place of files. */
export function pageComponents(page: WebPage): Component[] {
  return page.headings
    .filter((h) => h.level === 0)
    .map((h) => ({ id: h.id, name: h.title, purpose: "", files: headingsIn(page, h.id).filter((x) => x !== h).map((x) => x.id) }));
}

export const sectionText = (page: Pick<WebPage, "headings">, section: string) =>
  headingsIn(page, section).map((h) => `${h.level ? `${h.title}\n` : ""}${h.text}`).join("\n").trim();

// ---------- quotes ----------

/** One character for one character, so positions stay the same. */
const plain = (s: string) => s.replace(/[\u2018\u2019\u201B\u2032]/g, "'").replace(/[\u201C\u201D\u201F\u2033]/g, '"').replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s/g, " ");

/** Finds a quote and returns the page's own characters. Only spacing, footnote marks and the style of quotes and dashes may differ. */
export function findQuote(text: string, quote: string): string | null {
  const wanted = plain(quote).trim().replace(/^(\.\.\.|\u2026)\s*|\s*(\.\.\.|\u2026)$/g, "").replace(/ +/g, " ");
  const size = countWords(wanted);
  if (size < MIN_QUOTE || size > MAX_QUOTE) return null;
  const pattern = wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "(?: *\\[\\w{1,3}\\])* +");
  const found = new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "u").exec(plain(text));
  return found && text.slice(found.index, found.index + found[0].length).replace(/\s+/g, " ");
}

export const isOnPage = (page: Pick<WebPage, "headings">, { id, quote }: PageQuote) => {
  const at = page.headings.find((h) => h.id === id);
  return at !== undefined && findQuote(at.text, quote) === quote;
};

const bare = (s: string) => plain(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** True if `said` repeats 15 or more words of the page in a row. */
export function copiesPage(text: string, said: string): boolean {
  const page = ` ${bare(text).join(" ")} `;
  const words = bare(said);
  return words.some((_, i) => i + MAX_QUOTE < words.length && page.includes(` ${words.slice(i, i + MAX_QUOTE + 1).join(" ")} `));
}

// ---------- AI's questions ----------

const ABOUT_WORDING = /\bhow many\b|\b(which|what) (word|phrase|term|year|date|number|percentage|section|heading|example)\b|\bwhat (does|do|did) the (page|article|author|text|section|guide|docs|documentation) (say|call|state|mention|list|describe)\b|\baccording to the\b|\bwho (wrote|said|invented|founded|created|coined)\b|\bwhen (was|were|did)\b|\bquote\b/i;
const POINTS_AT_PAGE = /\b(the|this) (passage|excerpt|article|author)\b|\bthis (page|section|text)\b|\bintroduction['’]s\b/i;
const UNSETTLED = /\b(the )?(page|article|text|section|excerpt) (does not|doesn't|never) (say|state|explain|specify|mention|settle)|\bexcerpt\b|\?\s*$/i;

/** The question with its quotes in the page's own words, or a fixed phrase saying why it was dropped. */
export function checkDraft(sections: { id: string; text: string }[], q: { type: unknown; question: unknown; answer: unknown; evidence: unknown }): PageDraft | string {
  if (!PAGE_TYPES.includes(q.type as PageType) || typeof q.question !== "string" || typeof q.answer !== "string" || !Array.isArray(q.evidence)) return "wrong shape";
  const question = q.question.trim();
  const answer = q.answer.trim();
  const evidence: PageQuote[] = [];
  for (const [i, raw] of q.evidence.slice(0, 2).entries()) {
    const at = typeof raw === "string" ? sections.map((s) => ({ id: s.id, quote: findQuote(s.text, raw) })).find((f) => f.quote !== null) : undefined;
    if (at?.quote && !evidence.some((e) => e.quote === at.quote)) evidence.push({ id: at.id, quote: at.quote });
    // The first quote settles the answer, so it must be real.
    else if (!i) return typeof raw === "string" && countWords(raw) > MAX_QUOTE ? "quote too long" : typeof raw === "string" && countWords(raw) < MIN_QUOTE ? "quote too short" : "quote not in these parts of the page";
  }
  if (!evidence.length) return "no quote";
  if (question.length < 20 || question.length > 500 || !answer || answer.length > 600) return "bad length";
  if (ABOUT_WORDING.test(question)) return "asks about wording or trivia";
  if (POINTS_AT_PAGE.test(question) || POINTS_AT_PAGE.test(answer)) return "talks about the page instead of its subject";
  if (UNSETTLED.test(answer)) return "the page doesn't settle the answer";
  if (evidence.some((e) => bare(question).join(" ").includes(bare(e.quote).join(" ")))) return "the question contains its own quote";
  const all = sections.map((s) => s.text).join("\n");
  if (copiesPage(all, question) || copiesPage(all, answer)) return "copies the page";
  return { type: q.type as PageType, question, answer, evidence };
}

const EXERCISE = /\b(challenges?|exercises?|quiz|homework|practice problems)\b/i;

/** Sections worth asking about, longest first. Exercises set tasks; they don't explain ideas. */
export function askable(page: WebPage): string[] {
  const size = (id: string) => headingsIn(page, id).reduce((n, h) => n + h.words, 0);
  const all = page.headings.filter((h) => h.level === 0 && !EXERCISE.test(h.title)).map((h) => h.id).sort((a, b) => size(b) - size(a));
  const big = all.filter((id) => size(id) >= 60);
  return big.length ? big : all.length ? all.slice(0, 1) : page.headings.slice(0, 1).map((h) => h.id);
}

/** Different sections and types before a second question on any of them. */
export function pickDrafts(drafts: PageDraft[], most: number): PageDraft[] {
  const left = drafts.filter((d, i) => drafts.findIndex((o) => o.evidence[0].quote === d.evidence[0].quote) === i);
  const picked: PageDraft[] = [];
  while (left.length && picked.length < most) {
    const cost = (d: PageDraft) => picked.filter((p) => sectionOf(p.evidence[0].id) === sectionOf(d.evidence[0].id)).length * 2 + picked.filter((p) => p.type === d.type).length;
    const best = left.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    picked.push(best);
    left.splice(left.indexOf(best), 1);
  }
  return picked;
}

export const NO_REFERENCE = "AI wasn't available to write an answer to compare with. Reread this part of the page.";

/** Without AI: open questions about the ideas under each heading, with its opening words as the quote. */
export function plainDrafts(page: WebPage, most: number): PageDraft[] {
  const ask: Record<PageType, (about: string) => string> = {
    idea: (about) => `Explain the main idea of ${about} in your own words, then apply it to a concrete example of your own.`,
    reason: (about) => `What reasons support the main point of ${about}? Say why they hold.`,
    consequence: (about) => `Suppose someone ignored the main point of ${about}. What would follow, and why?`,
  };
  const places = askable(page).map((id) => headingsIn(page, id)).flatMap((hs) => {
    const at = [...hs].sort((a, b) => b.words - a.words)[0];
    const line = at.text.split("\n").find((l) => countWords(l) >= 8) ?? "";
    const quote = findQuote(at.text, line.trim().split(/\s+/).slice(0, 12).join(" "));
    return quote ? [{ about: hs[0].id === "0" ? "the opening part" : `“${hs[0].title}”`, evidence: [{ id: at.id, quote }] }] : [];
  });
  // A short page has fewer sections than questions, so they are asked about in more than one way.
  return Array.from({ length: Math.min(most, places.length * PAGE_TYPES.length) }, (_, i) => {
    const place = places[i % places.length];
    const type = PAGE_TYPES[(i + Math.floor(i / places.length) * Number(places.length % PAGE_TYPES.length === 0)) % PAGE_TYPES.length];
    return { type, question: ask[type](place.about), answer: NO_REFERENCE, evidence: place.evidence };
  });
}

// ---------- links ----------

const encode = (s: string) => encodeURIComponent(s).replace(/-/g, "%2D");
/** A link to a heading, or to the quoted words in browsers that support it. */
export function pageLink(page: WebPage, id: string, quote = ""): string {
  const at = page.headings.find((h) => h.id === id);
  const anchor = at?.anchor ? encodeURIComponent(at.anchor) : "";
  return `${page.url}${anchor || quote ? "#" : ""}${anchor}${quote ? `:~:text=${encode(quote)}` : ""}`;
}

export function pageCoverage({ words, read }: WebPage): string {
  const n = (x: number) => x.toLocaleString("en");
  return read >= words ? `Read all ${n(words)} words of its main text.` : `Read ${n(read)} of the ${n(words)} words in its main text. The longest parts were cut short.`;
}
