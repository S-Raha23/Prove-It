// The repo viva in plain code: cutting excerpts, checking evidence, questions from the
// import graph, and marks. No AI and no browser here, so Node can test it.
import type { LineStatus } from "./engine";
import { PAGE_TYPES, type PageType } from "./page.ts";
import { importTargets, isSide, type Component, type Edge, type Outline } from "./repo.ts";
import type { Attempt, Viva } from "./viva";

export type Mark = 0 | 1 | 2;
export type Evidence = { file: string; start: number; end: number; quote: string };
/** Part of a real file. `start` is the number of its first line. */
export type Code = { file: string; start: number; lines: string[] };
export type Edit = { line: number; before: string; after: string };
export type Option = { id: string; label: string; affected: boolean; /** Files from the option to the changed file. */ chain: string[] };

type Base = { id: string; component: string; question: string; /** What the code does, in a sentence or two. */ answer: string; evidence: Evidence[] };
export type RepoQuestion = Base &
  (
    | { type: "breaks"; options: Option[] }
    | { type: "design" | "trace" | "impact" | "why"; codes: Code[] }
    | { type: "change"; code: Code; edit: Edit }
    | { type: "run"; code: Code; viva: Viva }
    /** About a web page. `file` in its evidence is a heading's id. The passage is for marking and is never shown. */
    | { type: PageType; passage: string }
  );
export type QuestionType = RepoQuestion["type"];
/** Answered in words and marked by AI. */
export type WrittenQuestion = Extract<RepoQuestion, { type: WrittenType | PageType }>;
export const WRITTEN = ["design", "trace", "impact", "why", "change"] as const;
export type WrittenType = (typeof WRITTEN)[number];
export const isWritten = (q: RepoQuestion): q is WrittenQuestion => (WRITTEN as readonly string[]).includes(q.type) || isAboutPage(q);
export const isAboutPage = (q: RepoQuestion): q is Extract<RepoQuestion, { type: PageType }> => (PAGE_TYPES as readonly string[]).includes(q.type);
/** All the code a question is about, as it really is. */
export const codesOf = (q: RepoQuestion): Code[] => ("codes" in q ? q.codes : "code" in q ? [q.code] : []);

export const TYPE_NAME: Record<QuestionType, string> = {
  design: "Architecture",
  trace: "Trace the call",
  impact: "What breaks?",
  why: "Design decision",
  change: "Spot the change",
  breaks: "What depends on it?",
  run: "Run it",
  idea: "Main idea",
  reason: "Reason",
  consequence: "Consequence",
};
export const MAX_QUESTIONS = 5;
export const MAX_EXCERPT = 60;

// ---------- evidence ----------

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Finds a quote in a file. Only spacing may differ, and the text returned is the file's own.
 * If the claimed lines are off, the nearest real match wins. Null means the quote isn't there.
 */
export function locate(lines: string[], quote: string, claimed: number): { start: number; end: number; quote: string } | null {
  const wanted = squash(quote);
  if (wanted.length < 6 || !/\w/.test(wanted)) return null;
  const height = quote.trim().split("\n").filter((l) => l.trim()).length;
  let best: { start: number; end: number; quote: string } | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    // A few extra lines allow for blank ones the quote left out.
    for (let j = i; j < Math.min(lines.length, i + height + 3); j++) {
      if (!squash(lines.slice(i, j + 1).join(" ")).includes(wanted)) continue;
      const found = { start: i + 1, end: j + 1, quote: lines.slice(i, j + 1).join("\n") };
      if (!squash(lines.slice(i + 1, j + 1).join(" ")).includes(wanted) && (!best || Math.abs(found.start - claimed) < Math.abs(best.start - claimed))) best = found;
      break;
    }
  }
  return best;
}

export function checkEvidence(sources: Record<string, string>, { file, start, end, quote }: Evidence): boolean {
  const source = sources[file];
  return source !== undefined && source.split(/\r?\n/).slice(start - 1, end).join("\n") === quote;
}

/** Every quote a question relies on, including the line it edits. */
export function allEvidence(q: RepoQuestion): Evidence[] {
  return [
    ...q.evidence,
    ...(q.type === "change" ? [{ file: q.code.file, start: q.edit.line, end: q.edit.line, quote: q.edit.before }] : []),
  ];
}

/** The whole function or class around a line, with the comments above it. */
export function excerpt(file: string, source: string, items: Outline["items"], near: number): Code {
  const lines = source.split(/\r?\n/);
  const nearest = items.filter((i) => i.line <= near).at(-1);
  // Typing overloads repeat a function's name with no body. The last one is the real function.
  const item = nearest && lines.slice(nearest.line - 1, nearest.line + 6).some((l) => /(:\s*\.\.\.|\)\s*:\s*[^{]*;)\s*$/.test(l)) ? items.filter((i) => i.name === nearest.name).at(-1) : nearest;
  // A long function is cut around the line asked about.
  const first = item && near - item.line < MAX_EXCERPT ? item.line : Math.max(1, near - 10);
  const indent = (s: string) => s.length - s.trimStart().length;
  const base = indent(lines[first - 1] ?? "");
  let last = first;
  for (let i = first; i < lines.length; i++) {
    const row = lines[i];
    if (!row.trim() || indent(row) > base) {
      if (row.trim()) last = i + 1;
      continue;
    }
    if (!/^\s*[)\]}{]/.test(row)) break;
    last = i + 1;
    if (!/[{([:,]\s*$/.test(row)) break;
  }
  let top = first;
  while (top > 1 && first - top < 10 && /^\s*(\/\/|\/?\*|#|@)/.test(lines[top - 2])) top--;
  last = Math.min(lines.length, Math.max(last, first + 7), top + MAX_EXCERPT - 1);
  return { file, start: top, lines: lines.slice(top - 1, last).map((l) => l.slice(0, 300)) };
}

/** A docstring or a leading comment of three lines or more, as indexes. It would push the logic out of sight. */
export function docLines(lines: string[]): { from: number; to: number } | null {
  let from = lines.findIndex((l) => l.trim());
  if (from < 0) return null;
  let to = from;
  if (/^\s*\/\*/.test(lines[from])) while (to < lines.length && !lines[to].includes("*/")) to++;
  else {
    // The first statement after a Python signature, which may span lines.
    from = lines.findIndex((l) => /^\s*(async\s+def|def|class)\b/.test(l));
    if (from < 0) return null;
    while (from < lines.length && !/:\s*(#.*)?$/.test(lines[from])) from++;
    do from++; while (from < lines.length && !lines[from].trim());
    const mark = /^\s*[rRuU]?("""|''')/.exec(lines[from] ?? "")?.[1];
    if (!mark) return null;
    to = from;
    if (lines[from].split(mark).length < 3) do to++; while (to < lines.length && !lines[to].includes(mark));
  }
  return to < lines.length - 1 && to - from >= 2 ? { from, to } : null;
}

const bare = (line: string) => squash(line.replace(/(^|\s)(\/\/|#).*$/, ""));

/** One meaningful edit to one real line of code, with the original indentation. Null if it isn't that. */
export function makeEdit(code: Code, line: number, replacement: string): Edit | null {
  const before = code.lines[line - code.start];
  if (before === undefined || /\n/.test(replacement.trim()) || replacement.length > 300) return null;
  const old = bare(before);
  const now = bare(replacement);
  if (!old || !now || !/\w/.test(old) || /^\s*(\/?\*|"""|''')/.test(before) || old.replace(/\s/g, "") === now.replace(/\s/g, "")) return null;
  return { line, before, after: before.slice(0, before.length - before.trimStart().length) + replacement.trim() };
}

// ---------- What depends on it? ----------

type Graph = { components: Component[]; outlines: Outline[]; edges: Edge[]; /** Files that import a repo file we didn't read. */ openEnded: number[] };

/** Everything that imports a file, directly or not, with the next file on the way back to it. */
function dependents(target: number, edges: Edge[]): Map<number, number> {
  const next = new Map<number, number>([[target, target]]);
  const queue = [target];
  for (let at = queue.shift(); at !== undefined; at = queue.shift())
    for (const { from, to } of edges)
      if (to === at && !next.has(from)) {
        next.set(from, at);
        queue.push(from);
      }
  next.delete(target);
  return next;
}

export type Breaks = { target: number; component: string; options: Option[]; score: number };

/** Files whose dependents make a fair question: some parts are affected and at least two are not. */
export function breaksCandidates({ components, outlines, edges: every, openEnded }: Graph): Breaks[] {
  const edges = every.filter((e) => !e.types);
  // Whatever leads to an unread file could reach the changed one through it, so "not affected" can't be promised.
  const unsure = new Set(openEnded.flatMap((i) => [i, ...dependents(i, edges).keys()]));
  const index = new Map(outlines.map((o, i) => [o.path, i]));
  const traced = new Set(edges.flatMap((e) => [e.from, e.to]));
  const found: Breaks[] = [];
  outlines.forEach((file, target) => {
    const own = components.find((c) => c.files.includes(file.path));
    if (!own || isSide(file.path) || !file.items.length) return;
    const back = dependents(target, edges);
    const loosely = dependents(target, every); // also through types, which would make a debatable option
    // One lone dependent is usually a re-export, which nobody needs to reason about.
    if ([...back.keys()].filter((i) => !isSide(outlines[i].path)).length < 2) return;
    const chain = (from: number) => {
      const steps = [from];
      while (steps[steps.length - 1] !== target) steps.push(back.get(steps[steps.length - 1])!);
      return steps.map((i) => outlines[i].path);
    };
    const parts = components
      // A part that no import touches could be affected in ways we can't see. Tests and examples always depend on everything.
      .filter((c) => c !== own && c.files.some((f) => traced.has(index.get(f)!)) && c.files.filter(isSide).length * 2 < c.files.length)
      .map((c) => ({ ...c, files: c.files.filter((f) => !isSide(f)) }))
      .filter((c) => c.files.some((f) => back.has(index.get(f)!)) || !c.files.some((f) => loosely.has(index.get(f)!) || unsure.has(index.get(f)!)))
      .map((c): Option => {
        const hit = c.files.map((f) => index.get(f)!).filter((i) => back.has(i)).map(chain).sort((a, b) => a.length - b.length)[0];
        return { id: c.id, label: c.name, affected: Boolean(hit), chain: hit ?? [] };
      });
    // What the file itself imports is the classic wrong answer, so it comes first.
    const uses = new Set(edges.filter((e) => e.from === target).map((e) => outlines[e.to].path));
    const inUse = (o: Option) => Number(components.find((c) => c.id === o.id)!.files.some((f) => uses.has(f)));
    let yes = parts.filter((o) => o.affected);
    let no = parts.filter((o) => !o.affected).sort((a, b) => inUse(b) - inUse(a));
    let byFile = false;
    if (!yes.length || no.length < 2) {
      // Too tangled at the level of parts, so ask about single files.
      byFile = true;
      const files = outlines.map((o, i) => ({ path: o.path, i })).filter(({ path, i }) => i !== target && traced.has(i) && !isSide(path) && (back.has(i) || !(loosely.has(i) || unsure.has(i))));
      const option = (path: string, i: number): Option => ({ id: path, label: path, affected: back.has(i), chain: back.has(i) ? chain(i) : [] });
      yes = files.filter((f) => back.has(f.i)).map((f) => option(f.path, f.i)).sort((a, b) => a.chain.length - b.chain.length);
      no = files.filter((f) => !back.has(f.i)).map((f) => option(f.path, f.i)).sort((a, b) => Number(uses.has(b.id)) - Number(uses.has(a.id)));
    }
    if (!yes.length || no.length < 2) return;
    // An indirect dependent is the interesting one, so keep one if there is any.
    const far = yes.find((o) => o.chain.length > 2);
    const right = [...new Set([yes[0], ...(far ? [far] : []), ...yes])].slice(0, 3);
    const options = [...right, ...no.slice(0, 5 - right.length)].sort((a, b) => a.label.localeCompare(b.label));
    const score = Math.min(back.size, 8) + (far ? 4 : 0) + (byFile ? 0 : 4) + Math.min(file.items.length, 6) / 2;
    found.push({ target, component: own.id, options, score });
  });
  return found.sort((a, b) => b.score - a.score);
}

/** The statement in one file that imports another, as evidence. */
export function importStatement(path: string, source: string, target: string, all: Set<string>, configs: Map<string, string>): Evidence | null {
  const lines = source.split(/\r?\n/);
  const starts = (row: string) => /^\s*(import|export|from)\b|\brequire\s*\(|\bimport\s*\(/.test(row);
  for (let i = 0; i < lines.length; i++) {
    if (!starts(lines[i])) continue;
    for (let j = i; j < Math.min(lines.length, i + 40) && (j === i || !starts(lines[j])); j++) {
      const content = lines.slice(i, j + 1).join("\n");
      if (importTargets([{ path, content }], all, configs, true)[0].includes(target)) return { file: path, start: i + 1, end: j + 1, quote: content };
    }
  }
  return null;
}

export function breaksQuestion(pick: Breaks, outlines: Outline[], sources: Record<string, string>, all: Set<string>, configs: Map<string, string>): RepoQuestion | null {
  const file = outlines[pick.target].path;
  const evidence: Evidence[] = [];
  for (const { chain } of pick.options.filter((o) => o.affected))
    for (let i = 0; i + 1 < chain.length; i++) {
      if (evidence.some((e) => e.file === chain[i] && e.quote && importTargets([{ path: e.file, content: e.quote }], all, configs, true)[0].includes(chain[i + 1]))) continue;
      const found = importStatement(chain[i], sources[chain[i]] ?? "", chain[i + 1], all, configs);
      if (!found) return null;
      evidence.push(found);
    }
  const names = pick.options.filter((o) => o.affected).map((o) => o.label);
  const byFile = pick.options.every((o) => o.id === o.label);
  return {
    id: `breaks-${pick.target}`,
    type: "breaks",
    component: pick.component,
    question: `Suppose ${file} started behaving differently. Which of these ${byFile ? "files" : "parts"} could be affected, because they import it directly or through other files?`,
    answer: `Going by the imports, a change there can reach ${list(names)}. ${pick.options.length - names.length === 1 ? "The other one doesn't" : "The others don't"} import it, even indirectly, in the files we read.`,
    evidence,
    options: pick.options,
  };
}

export function list(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// ---------- Run it ----------

const ENGINE_MODULES = /^(math|collections|itertools|functools|heapq|bisect|string|re|typing|operator)$/;
const ENGINE_SOURCE = 6_000;

const BUILTINS = new Set("abs all any ascii bin bool bytearray bytes callable chr complex dict divmod enumerate filter float format frozenset hash hex int isinstance issubclass iter len list map max min next object oct ord pow range repr reversed round set slice sorted str sum tuple zip if elif else while for in not and or is return lambda assert del with except raise yield".split(" "));

export type PythonFunction = { file: string; name: string; args: string[]; start: number; end: number; /** Same line numbers as the file; everything unrelated is blank. */ source: string; inputs: string[]; /** Higher means more logic to reason about in fewer lines. */ score: number };

/** Small top-level functions that might run on their own. The engine has the last word. */
export function pythonFunctions(file: string, source: string, { items, language }: Outline): PythonFunction[] {
  if (language !== "Python" || isSide(file)) return [];
  const lines = source.split(/\r?\n/);
  const found: PythonFunction[] = [];
  for (const { line, kind, name } of items) {
    if (kind !== "function" || name.includes(".") || !/^def /.test(lines[line - 1]) || /^@/.test(lines[line - 2] ?? "")) continue;
    let end = line;
    for (let i = line; i < lines.length && (!lines[i].trim() || /^[\s)#]/.test(lines[i])); i++) if (/^[\s)]/.test(lines[i]) && lines[i].trim()) end = i + 1;
    const body = lines.slice(line - 1, end);
    const text = body.join("\n");
    const head = /^def \w+\(([\s\S]*?)\)\s*(?:->[^\n]*)?:/.exec(text);
    if (!head || body.length < 4 || body.length > 45 || !/\breturn\s+\S/.test(text)) continue;
    const words = text.replace(/"""[\s\S]*?"""|"[^"\n]*"|'[^'\n]*'|#[^\n]*/g, "");
    if (/\b(yield|await|self|cls|open|input|print|eval|exec|os|sys|subprocess|global|import|hasattr|getattr)\b/.test(words)) continue;
    const params = splitParams(head[1]);
    if (!params.length || params.length > 4 || params.some((p) => p.startsWith("*") || p === "/")) continue;
    const kept = lines.map((row, i) => {
      if (i >= line - 1 && i < end) return row;
      const from = /^from\s+(\w+)[\w.]*\s+import\s+([^(#]+)$/.exec(row);
      const plain = /^import\s+(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(row);
      const constant = /^([A-Z_][A-Z0-9_]*)\s*(?::[^=]+)?=\s*[-\d"'([{]/.exec(row);
      const names = from ? from[2].split(",").map((n) => n.trim().split(/\s+as\s+/).at(-1)!) : plain ? [plain[2] ?? plain[1]] : constant ? [constant[1]] : [];
      const library = from?.[1] ?? plain?.[1];
      if (library && !ENGINE_MODULES.test(library)) return "";
      return names.some((n) => new RegExp(`\\b${n}\\b`).test(text)) ? row : "";
    });
    const alone = kept.slice(0, end).join("\n");
    // Whatever it calls must be built in, or defined in what we kept.
    const defines = (n: string) => new RegExp(`\\b${n}\\s*(:[^=\\n]+)?=[^=]|\\bfor\\b[^\\n]*\\b${n}\\b[^\\n]*\\bin\\b|\\bas\\s+${n}\\b|\\bimport\\b[^\\n]*\\b${n}\\b|def ${n}\\b`).test(alone) || params.some((p) => p.split(/\W/)[0] === n);
    if ([...words.slice(head[0].length).matchAll(/(?<![.\w])([A-Za-z_]\w*)\s*\(/g)].some((m) => !BUILTINS.has(m[1]) && !defines(m[1]))) continue;
    if (alone.length > ENGINE_SOURCE) continue;
    const logic = (text.match(/\b(if|elif|for|while|and|or|not|min|max|break)\b|[<>]=?|[=!]=|[-+*%]/g) ?? []).length;
    found.push({ file, name, args: params.map((p) => /^\w+/.exec(p)?.[0] ?? p), start: line, end, source: alone, inputs: guessInputs(params), score: Math.min(logic, 20) - body.length / 6 });
  }
  return found.sort((a, b) => b.score - a.score);
}

function splitParams(text: string): string[] {
  const parts = [""];
  let depth = 0;
  for (const c of text.replace(/#[^\n]*/g, "")) {
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c)) depth--;
    if (c === "," && !depth) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Plain inputs for when AI can't suggest any. The engine rejects the ones that don't work. */
function guessInputs(params: string[]): string[] {
  const STR = ['"--name"', '"one two three"', '"a"', '""', '"a.b"', '"Ab1"'];
  const INT = ["3", "10", "0", "7", "1", "25"];
  const LIST = ["[3, 1, 2]", "[1]", "[]", "[2, 2, 5]", "['a', 'b']", "['--a', '-b']"];
  const pool = (p: string): string[] | null => {
    const type = /:\s*([^=]+)/.exec(p)?.[1] ?? "";
    if (/\bbool\b/.test(type) || /=\s*(True|False)/.test(p)) return ["True", "False", "True", "False", "True", "False"];
    if (/list|sequence|iterable|tuple|set\b/i.test(type)) return LIST;
    if (/\bstr\b/.test(type) || /=\s*["']/.test(p)) return STR;
    if (/\b(int|float)\b/.test(type) || /=\s*\d/.test(p)) return INT;
    return null;
  };
  const required = params.filter((p) => !p.includes("="));
  const used = required.length ? required : params.slice(0, 1);
  const rows = (fallback: string[]) => STR.map((_, i) => used.map((p) => (pool(p) ?? fallback)[i]).join(", "));
  if (used.every(pool)) return rows(STR);
  return [0, 3].flatMap((i) => [rows(STR)[i], rows(INT)[i], rows(LIST)[i]]);
}

// ---------- answers and marks ----------

export type RepoAnswer = {
  question: RepoQuestion;
  skipped: boolean;
  /** null when AI couldn't mark it. */
  mark: Mark | null;
  picked?: string[]; // breaks: option ids
  text?: string; // written answers
  attempt?: Attempt; // run
  feedback?: string;
  /** What they seem to think the code does. */
  seems?: string | null;
  followUp?: { question: string; status: "open" | "skipped" | "done" | "unmarked"; answer?: string; feedback?: string };
};

export function markBreaks(options: Option[], picked: string[]): Mark {
  const wrong = options.filter((o) => o.affected !== picked.includes(o.id)).length;
  if (!wrong) return 2;
  return wrong === 1 && options.some((o) => o.affected && picked.includes(o.id)) ? 1 : 0;
}

export function seemsFromPicks(options: Option[], picked: string[]): string {
  const extra = options.filter((o) => !o.affected && picked.includes(o.id)).map((o) => o.label);
  const missed = options.filter((o) => o.affected && !picked.includes(o.id)).map((o) => o.label);
  return [
    extra.length ? `You seem to think a change there reaches ${list(extra)}.` : "",
    missed.length ? `You seem to think ${list(missed)} ${missed.length === 1 ? "doesn't" : "don't"} depend on it.` : "",
  ].filter(Boolean).join(" ");
}

/** 0 to 1, or null if it couldn't be marked. "Run it" uses the engine's own weights. */
export function score({ question, mark, attempt }: RepoAnswer): number | null {
  if (question.type === "run" && attempt) return attempt.reasoning === null ? Number(attempt.correct) : 0.6 * Number(attempt.correct) + 0.2 * attempt.reasoning;
  return mark === null ? null : mark / 2;
}

/** Same thresholds as heatmap() in engine.py. */
export const statusOf = (s: number): LineStatus => (s >= 0.75 ? "proven" : s >= 0.35 ? "shaky" : "gap");

export function componentStatus(components: Component[], answers: RepoAnswer[]): Record<string, LineStatus> {
  return Object.fromEntries(
    components.map(({ id }) => {
      const scores = answers.filter((a) => a.question.component === id).map(score).filter((s) => s !== null);
      return [id, scores.length ? statusOf(scores.reduce((a, b) => a + b, 0) / scores.length) : "untested"];
    }),
  );
}

const holds = (c: Code, e: Evidence) => e.file === c.file && e.start >= c.start && e.end < c.start + c.lines.length;

/** Leaves out code that AI looked at but the question doesn't rely on: neither quoted nor named. */
export function relevantCodes(codes: Code[], { question, answer, evidence }: Pick<Base, "question" | "answer" | "evidence">): Code[] {
  const named = [...`${question} ${answer}`.matchAll(/`([^`]+)`/g)].flatMap((m) => m[1].match(/[A-Za-z_$][\w$]*/g) ?? []);
  const defines = (c: Code) => {
    const head = c.lines.find((l) => l.trim() && !/^\s*(\/\/|\/?\*|#(?![\w$]+\s*\()|@)/.test(l)) ?? "";
    const name = (/\b(?:def|class|function\*?|const|let|var)\s+([A-Za-z_$][\w$]*)/.exec(head) ?? /^\s*(?:(?:export|default|static|async|public|private|protected|get|set)\s+)*\*?#?([A-Za-z_$][\w$]*)/.exec(head))?.[1];
    return name !== undefined && named.includes(name);
  };
  return codes.filter((c) => evidence.some((e) => holds(c, e)) || defines(c));
}

/** The files a question was about: the ones its answer rests on. */
export const filesOf = (q: RepoQuestion): string[] =>
  q.type === "breaks" ? [q.options.find((o) => o.affected)?.chain.at(-1) ?? ""].filter(Boolean) : [...new Set(q.evidence.map((e) => e.file))];

export function fileStatus(answers: RepoAnswer[]): Record<string, LineStatus> {
  const scores = new Map<string, number[]>();
  for (const a of answers) {
    const s = score(a);
    if (s !== null) for (const file of filesOf(a.question)) scores.set(file, [...(scores.get(file) ?? []), s]);
  }
  return Object.fromEntries([...scores].map(([file, list]) => [file, statusOf(list.reduce((a, b) => a + b, 0) / list.length)]));
}

export const nameOf = (components: Component[], id: string) => components.find((c) => c.id === id)?.name ?? "";

/** The answer in words, for the result page and for AI. */
export function answerText(a: RepoAnswer): string {
  const { question: q } = a;
  if (a.skipped) return "I'm not sure";
  if (q.type === "breaks") return a.picked?.length ? list(q.options.filter((o) => a.picked!.includes(o.id)).map((o) => o.label)) : "None of them";
  if (q.type === "run" && a.attempt) return `${a.attempt.given ? a.attempt.given.text || a.attempt.given.kind : "Not sure"}. ${a.attempt.reason}`;
  return [a.text, a.followUp?.answer].filter(Boolean).join("\nFollow-up: ");
}

export function markText(a: RepoAnswer): string {
  const s = score(a);
  return s === null ? "not marked" : s >= 0.75 ? "2" : s >= 0.35 ? "1" : "0";
}

export const isWeak = (a: RepoAnswer) => a.question.type === "run" ? (score(a) ?? 1) < 0.75 : a.mark !== null && a.mark < 2;

/** The file behind the lowest mark. */
export function rereadFirst(answers: RepoAnswer[]): Evidence | null {
  // Among equals, code they had to explain says more than a line that only imports something.
  const byImport = (a: RepoAnswer) => Number(a.question.type === "breaks");
  const weak = answers.filter(isWeak).sort((a, b) => score(a)! - score(b)! || byImport(a) - byImport(b))[0];
  if (!weak) return null;
  const { question: q } = weak;
  // For a missed dependent, the line that imports the file.
  const missed = q.type === "breaks" ? q.options.find((o) => o.affected && !weak.picked?.includes(o.id)) : undefined;
  return q.evidence.find((e) => e.file === missed?.chain[0]) ?? q.evidence[0] ?? null;
}

export const NOTHING_PROVEN = "None of the parts we asked about are proven yet.";
export type RepoReport = { understands: string; misunderstands: string };

export function fallbackRepoReport(components: Component[], answers: RepoAnswer[]): RepoReport {
  const status = componentStatus(components, answers);
  const named = (s: LineStatus) => components.filter((c) => status[c.id] === s).map((c) => c.name);
  const weak = answers.filter(isWeak);
  const idea = weak.find((a) => a.seems)?.seems;
  return {
    understands: named("proven").length ? `You showed you understand ${list(named("proven"))}.` : NOTHING_PROVEN,
    misunderstands: idea ?? (weak.length ? `The answers were weakest on ${list([...new Set([...named("gap"), ...named("shaky")])]) || "the main points"}.` : "No misunderstanding showed up in these questions."),
  };
}

/** "Run it" first: it is self-contained, and its answer is settled by running code. Then overview to detail. */
const DEPTH: QuestionType[] = ["run", "breaks", "design", "trace", "impact", "why", "change"];
export const inOrder = (questions: RepoQuestion[]) => [...questions].sort((a, b) => DEPTH.indexOf(a.type) - DEPTH.indexOf(b.type));

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
/** Exact lines on GitHub at the scanned commit, so they never move. */
export const githubLink = (repo: string, commit: string, { file, start, end }: Pick<Evidence, "file" | "start" | "end">) =>
  `https://github.com/${repo}/blob/${commit}/${encodePath(file)}#L${start}${end > start ? `-L${end}` : ""}`;
