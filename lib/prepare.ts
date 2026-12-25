// Prepares a repo viva in the browser: AI chooses and writes, plain code cuts, checks and orders.
import { choosePlaces, suggestInputs, writePageQuestions, writeQuestions, type Place } from "./ask";
import { getEngine } from "./engine";
import { findCalls } from "./flow";
import type { RepoScan } from "./github";
import { askable, headingsIn, isOnPage, pickDrafts, plainDrafts, sectionOf, sectionText, type WebPage } from "./page";
import {
  MAX_QUESTIONS, allEvidence, breaksCandidates, breaksQuestion, checkEvidence, excerpt, inOrder, isAboutPage, makeEdit, pythonFunctions, relevantCodes,
  type Breaks, type Code, type RepoQuestion,
} from "./questions";
import { mapRequest, type Component } from "./repo";

/** `summary` is null when AI was unavailable and the parts are folders. */
export type RepoMapData = {
  scan: RepoScan;
  summary: string | null;
  components: Component[];
  /** Set on the saved example: when it was scanned, and its questions. */
  saved?: { date: string; questions: RepoQuestion[] };
};

/** A web page in the same screens: sections are its components, headings its files. */
export type PageMapData = { page: WebPage; components: Component[]; saved?: { date: string; questions: RepoQuestion[]; /** Whose text it is, and its licence. */ credit: string } };
export type VivaMap = RepoMapData | PageMapData;

export type Prepared = { questions: RepoQuestion[]; /** False when AI wrote none of them. */ usedAi: boolean };

const CHANGE_QUESTION = "One line here was changed, so it no longer matches the real file. What would go wrong when this code runs, and why?";
const ENOUGH = 4; // below this, the import graph fills a gap
const TRY_FUNCTIONS = 8;
const MAX_PASSAGE = 44_000; // what the marking route accepts
const ASK_INPUTS_FOR = 2;
const MAX_BREAKS_ALONE = 3; // more of the same type would only be repetition

export async function prepareQuestions({ scan, summary, components }: RepoMapData): Promise<Prepared> {
  const graph = { components, outlines: scan.outlines, edges: scan.edges, openEnded: scan.openEnded };
  const hubs = breaksCandidates(graph).slice(0, 12);
  const { files } = mapRequest(scan.name, "", "", scan.outlines, scan.edges);
  const [run, chosen] = await Promise.all([
    runQuestion(scan, components),
    summary === null ? null : choosePlaces(files, components, findCalls(scan.outlines, scan.sources, scan.edges), MAX_QUESTIONS),
  ]);

  const all = new Set(scan.paths);
  const configs = new Map(Object.entries(scan.sources).filter(([path]) => path.endsWith(".json")));
  const breaks: RepoQuestion[] = [];
  const addBreaks = (list: Breaks[], upTo: number, spread = true) => {
    for (const hub of list) {
      if (breaks.length >= upTo) return;
      if (breaks.some((q) => q.id === `breaks-${hub.target}` || (spread && q.component === hub.component))) continue;
      const question = breaksQuestion(hub, scan.outlines, scan.sources, all, configs);
      if (question && verified(question, scan)) breaks.push(question);
    }
  };

  const room = MAX_QUESTIONS - (run ? 1 : 0);
  // More than needed, so a dropped question can usually be replaced at once.
  const written = chosen ? oneOfEach(await writeFor(oneOfEach(chosen.places).slice(0, 6), room, scan, summary ?? "", components)).slice(0, room) : [];
  // The import graph can fill a gap, because its answers are certain. Without AI it is most of the viva.
  const covered = new Set([...written, ...(run ? [run] : [])].map((q) => q.component));
  if (written.length && written.length + (run ? 1 : 0) < ENOUGH) addBreaks([...hubs.filter((h) => !covered.has(h.component)), ...hubs], 1);
  if (!written.length) addBreaks(hubs, MAX_BREAKS_ALONE, false);
  return { questions: inOrder([...breaks, ...written, ...(run ? [run] : [])]).slice(0, MAX_QUESTIONS), usedAi: written.length > 0 };
}

const verified = (q: RepoQuestion, scan: RepoScan) => allEvidence(q).length > 0 && allEvidence(q).every((e) => checkEvidence(scan.sources, e));

/** One of each type before a second of any, starting with the ones that say most about the author. */
const PRIORITY = ["trace", "design", "impact", "change", "why"];
function oneOfEach<T extends { type: string }>(places: T[]): T[] {
  const first = places.filter((p, i) => places.findIndex((q) => q.type === p.type) === i).sort((a, b) => PRIORITY.indexOf(a.type) - PRIORITY.indexOf(b.type));
  return [...first, ...places.filter((p) => !first.includes(p))];
}

async function writeFor(places: Place[], need: number, scan: RepoScan, summary: string, components: Component[]): Promise<RepoQuestion[]> {
  const cut = places.map((p) => {
    const codes: Code[] = [];
    for (const { file, line } of p.spots) {
      const { path, items } = scan.outlines[file];
      const code = excerpt(path, scan.sources[path], items, line);
      if (!codes.some((c) => c.file === code.file && c.start === code.start)) codes.push(code);
    }
    return { type: p.type, component: components[p.component].name, focus: p.focus, excerpts: codes };
  });
  if (!cut.length) return [];
  // Two requests at once take about half as long as one.
  const batches = [0, 1].map((half) => cut.map((_, i) => i).filter((i) => i % 2 === half)).filter((b) => b.length);
  const replies = await Promise.all(
    batches.map(async (batch, half) => {
      const share = Math.min(batch.length, half ? Math.floor(need / 2) : Math.ceil(need / 2));
      const reply = await writeQuestions(scan.name, summary, batch.map((i) => cut[i]), Math.max(1, share));
      return (reply?.questions ?? []).map((w) => ({ ...w, place: batch[w.place] }));
    }),
  );
  const made: RepoQuestion[] = [];
  for (const w of replies.flat().sort((a, b) => a.place - b.place)) {
    const place = places[w.place];
    if (!place || !w.evidence.length) continue;
    const base = { id: `${place.type}-${w.place}`, component: components[place.component].id, question: w.question, answer: w.answer, evidence: w.evidence };
    let question: RepoQuestion | null = null;
    if (place.type !== "change") question = { ...base, type: place.type, codes: relevantCodes(cut[w.place].excerpts, w) };
    else if (w.edit) {
      const [code] = cut[w.place].excerpts;
      const edit = makeEdit(code, w.edit.line, w.edit.replacement);
      if (edit) question = { ...base, type: "change", question: CHANGE_QUESTION, code, edit };
    }
    // The server checked against the excerpt; this checks against the file itself.
    if (question && verified(question, scan)) made.push(question);
  }
  return made;
}

/** One engine question on a function from the repo that really runs on its own. */
async function runQuestion(scan: RepoScan, components: Component[]): Promise<RepoQuestion | null> {
  const functions = scan.outlines
    .filter((o) => components.some((c) => c.files.includes(o.path)))
    .flatMap((o) => pythonFunctions(o.path, scan.sources[o.path], o).slice(0, 2))
    .sort((a, b) => b.score - a.score)
    .slice(0, TRY_FUNCTIONS);
  try {
    // Which of them run at all is settled first, so AI is asked for inputs only where they are useful.
    const works: { fn: (typeof functions)[number]; inputs: string[]; good: number }[] = [];
    for (const fn of functions) {
      // The belief feature needs code the engine accepts in full, not just a path that happens to run.
      if (!(await getEngine().analyze({ source: fn.source })).ok) continue;
      const tried = await getEngine().questions({ source: fn.source, func: fn.name, inputs: fn.inputs, n: 5 });
      if (tried.ok) works.push({ fn, inputs: fn.inputs, good: tried.questions.filter((q) => !q.trap && q.answerKind === "value").length });
    }
    // The more changes give a different answer, the more its behaviour depends on its logic.
    works.sort((a, b) => b.good - a.good);
    for (const { fn, inputs } of works.slice(0, ASK_INPUTS_FOR)) {
      const better = await suggestInputs(fn.source, { name: fn.name, line: fn.start, args: fn.args });
      for (const set of [better, inputs]) {
        if (!set.length) continue;
        const made = await getEngine().questions({ source: fn.source, func: fn.name, inputs: set, n: 5 });
        if (!made.ok) continue;
        const good = made.questions.filter((q) => !q.trap && q.answerKind === "value");
        const pick = good.find((q) => q.kind !== "constant") ?? good[0];
        if (!pick) continue;
        const lines = scan.sources[fn.file].split(/\r?\n/);
        return {
          id: "run",
          type: "run",
          component: components.find((c) => c.files.includes(fn.file))!.id,
          question: `Line ${pick.line} of ${fn.name} became "${pick.after}". What does ${pick.call} return now?`,
          answer: `The changed version ${pick.answerKind === "value" ? `returns ${pick.answer}` : "doesn't return"}; the real one returns ${pick.originalOutput}. ${pick.why.text}`,
          evidence: [{ file: fn.file, start: pick.line, end: pick.line, quote: lines[pick.line - 1] }],
          code: { file: fn.file, start: fn.start, lines: lines.slice(fn.start - 1, fn.end) },
          viva: { source: fn.source, func: fn.name, questions: [pick], testableLines: [] },
        };
      }
    }
  } catch {
    // Python is unavailable or a function hung. The viva goes on without this question.
  }
  return null;
}

/** Questions on a web page. AI writes them; plain code confirms every quote against the page. */
export async function preparePage({ page }: PageMapData): Promise<Prepared> {
  const ids = askable(page);
  // Two requests at once take about half as long as one. Each gets every other section.
  const halves = (ids.length > 1 ? [0, 1] : [0]).map((half) => ids.filter((_, i) => i % 2 === half || ids.length === 1));
  const drafts = await Promise.all(
    halves.map((part, i) => writePageQuestions(page, part.flatMap((id) => headingsIn(page, id).map((h) => h.id)), halves.length === 1 ? MAX_QUESTIONS : i ? 2 : 3)),
  );
  const good = pickDrafts(drafts.flat().filter((d) => d.evidence.every((e) => isOnPage(page, e))), MAX_QUESTIONS);
  const used = good.length ? good : plainDrafts(page, MAX_QUESTIONS);
  return {
    usedAi: good.length > 0,
    questions: used.map((d, i) => ({
      id: `page-${i}`,
      type: d.type,
      component: sectionOf(d.evidence[0].id),
      question: d.question,
      answer: d.answer,
      evidence: d.evidence.map((e) => ({ file: e.id, start: 1, end: 1, quote: e.quote })),
      passage: [...new Set(d.evidence.map((e) => sectionOf(e.id)))].map((id) => sectionText(page, id)).join("\n\n").slice(0, MAX_PASSAGE),
    })),
  };
}

/** What public/example-page.json holds. Its licence lets us keep the passages needed for marking. */
export const EXAMPLE_PAGE = {
  title: "Kubernetes: Cluster Architecture",
  url: "https://kubernetes.io/docs/concepts/architecture/",
  credit: "Page by The Kubernetes Authors, CC BY 4.0.",
};

export const loadExample = () => load<RepoMapData>("/example-repo.json");
export const loadExamplePage = () => load<PageMapData>("/example-page.json");

async function load<T extends VivaMap>(file: string): Promise<T | null> {
  try {
    const response = await fetch(file, { signal: AbortSignal.timeout(20_000) });
    const map = (await response.json()) as T;
    if (!response.ok || !map.saved?.questions.length) return null;
    return { ...map, saved: { ...map.saved, questions: inOrder(map.saved.questions) } };
  } catch {
    return null;
  }
}

/** What the static file holds: questions carry their own code, so the rest of the repo isn't saved. */
export function toExample(map: RepoMapData, questions: RepoQuestion[], date: string): RepoMapData {
  return { ...map, scan: { ...map.scan, sources: {}, paths: [] }, saved: { date, questions } };
}

/** The same for a page: headings, and only the passages that marking needs. */
export function toExamplePage({ page, components }: PageMapData, questions: RepoQuestion[], date: string): PageMapData {
  const text = (id: string) => page.headings.find((h) => h.id === id)?.text ?? "";
  return {
    components,
    page: { ...page, headings: page.headings.map((h) => ({ ...h, text: "" })) },
    saved: {
      date,
      credit: EXAMPLE_PAGE.credit,
      questions: questions.map((q) => (isAboutPage(q) ? { ...q, passage: [...new Set(q.evidence.map((e) => e.file))].map(text).join("\n\n") } : q)),
    },
  };
}
