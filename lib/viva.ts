// Pure helpers shared by the screens. Nothing here decides whether an answer is right.
import type { AnswerKind, BeliefMatch, LineStatus, Question, Reasoning, Result } from "./engine";

export type Viva = {
  source: string;
  func: string;
  questions: Question[];
  testableLines: number[];
};

/** A theory about a wrong answer that the engine confirmed by running it. */
export type Belief = BeliefMatch & {
  status: "fixed" | "confirmed" | "unclear"; // unclear until the test is answered
  answer?: string; // to the test
  skipped?: boolean;
};

export const BELIEF_MESSAGE: Record<Belief["status"], string> = {
  fixed: "You've got it now.",
  confirmed: "That confirms it. This is the idea to work on.",
  unclear: "Not quite. The theory may be wrong too.",
};

export const BELIEF_WORD: Record<Belief["status"], string> = { fixed: "Fixed", confirmed: "Confirmed", unclear: "Unclear" };

export type Attempt = {
  question: Question;
  given: { kind: AnswerKind; text: string } | null; // null = skipped
  reason: string;
  correct: boolean;
  reasoning: Reasoning;
  marking?: boolean; // the AI is still reading the reason
  searching?: boolean; // looking for a program that explains a wrong answer
  belief?: Belief;
  feedback?: string;
  followUp?: {
    question: string;
    status: "open" | "marking" | "done" | "unmarked" | "skipped";
    answer?: string;
    feedback?: string;
  };
};

/** One follow-up can raise the mark by at most 1, and never lowers it. */
export function raiseMark(before: Reasoning, judged: 0 | 1 | 2): Reasoning {
  return before === null ? null : (Math.max(before, Math.min(judged, before + 1)) as 0 | 1 | 2);
}

export type Heatmap = Extract<Result<"heatmap">, { ok: true }>;

/** The tested line with the lowest score, or null. */
export function weakestLine({ lines }: Pick<Heatmap, "lines">): number | null {
  const tested = Object.keys(lines).filter((n) => lines[n].status !== "untested");
  return tested.length ? Number(tested.reduce((a, b) => ((lines[b].score ?? 0) < (lines[a].score ?? 0) ? b : a))) : null;
}

export const STATUS_WORD: Record<LineStatus, string> = {
  proven: "Proven",
  shaky: "Shaky",
  gap: "Gap",
  untested: "Not tested",
};

export const UNMARKED = "Reasoning wasn't marked this time. Your score uses your predictions.";
export const PAGE_DISCLAIMER = "This is practice feedback. Don't use it alone to grade or accuse anyone.";
export const DISCLAIMER =
  "This is practice feedback, not proof of who wrote the code. Don't use it alone to grade or accuse anyone.";

export const toResults = (attempts: Attempt[]) =>
  attempts.map((a) => ({ line: a.question.line, correct: a.correct, reasoning: a.reasoning }));

export const isUnsure = (text: string) => /^i\s*(['’]?m|am) not sure[.!]?$/i.test(text.trim());

export function outcome(kind: AnswerKind, text: string): string {
  if (kind === "timeout") return "Never finishes";
  if (kind === "error") return text ? `Raises ${text}` : "Raises an error";
  return text;
}

export function predicted(attempt: Attempt): string {
  return attempt.given ? outcome(attempt.given.kind, attempt.given.text) : "Not sure";
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong. Please try again.";
}

export type Split = { step: number; original: Side; changed: Side };
type Side = { /** Set when the runs went to different lines. */ line?: number; code: string };

/** The moment the two runs part, for the picture. Null when they never do, or only at the very end. */
export function splitOf({ why, before, line, mutantSource }: Pick<Question, "why" | "before" | "line" | "mutantSource">): Split | null {
  if (why.step === null) return null;
  const [v] = why.vars;
  if (v) return { step: why.step, original: { code: `${v.name} = ${v.original}` }, changed: { code: `${v.name} = ${v.mutant}` } };
  const lines = /original goes to line (\d+) but the changed version goes to line (\d+)/.exec(why.text);
  if (!lines) return null;
  const rows = mutantSource.split("\n");
  const side = (n: number, original: boolean): Side => ({ line: n, code: original && n === line ? before : (rows[n - 1] ?? "").trim() });
  return { step: why.step, original: side(Number(lines[1]), true), changed: side(Number(lines[2]), false) };
}

/** Splits a one-line change into the shared start, the old and new text, and the shared end. */
export function diffLine(before: string, after: string) {
  const split = (s: string) => s.match(/\w+|\s+|\/\/=?|[<>=!+\-*/%]=|[^\w\s]/g) ?? [];
  const a = split(before);
  const b = split(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return {
    head: a.slice(0, start).join(""),
    removed: a.slice(start, a.length - end).join(""),
    added: b.slice(start, b.length - end).join(""),
    tail: a.slice(a.length - end).join(""),
  };
}

function lineList(lines: number[]): string {
  const sorted = [...lines].sort((a, b) => a - b);
  if (sorted.length === 1) return `line ${sorted[0]}`;
  return `lines ${sorted.slice(0, -1).join(", ")} and ${sorted[sorted.length - 1]}`;
}

/** The idea with the change it was about: on its own it can be true of the original code. */
export function beliefInContext({ question, belief }: Attempt): string {
  if (!belief) return "";
  const seem = belief.status === "fixed" ? "seemed" : "seem";
  return `When line ${question.line} became "${question.after}", you ${seem} to think: ${belief.misconception}`;
}

export type Report = { understands: string; gap: string; practise: string };

/** The no-AI report, built only from the recorded results. */
export function fallbackReport(attempts: Attempt[], heat: Heatmap): Report {
  const withStatus = (status: LineStatus) =>
    Object.keys(heat.lines).filter((n) => heat.lines[n].status === status).map(Number);
  const proven = withStatus("proven");
  const untested = withStatus("untested");
  const missed = attempts.filter((a) => !a.correct);
  const believed =
    missed.find((a) => a.belief?.status === "confirmed") ?? missed.find((a) => a.belief?.status === "unclear");
  const miss = (believed ?? missed[0])?.question;

  return {
    understands: proven.length
      ? `You correctly predicted what happens when ${lineList(proven)} ${proven.length > 1 ? "change" : "changes"}.`
      : "None of the tested lines are proven yet.",
    gap: believed
      ? beliefInContext(believed)
      : miss
      ? `The main gap is line ${miss.line}: you didn't predict what happens when "${miss.before}" becomes "${miss.after}".`
      : "No gap showed up in the lines tested.",
    practise: miss
      ? `Trace ${miss.call} by hand with that change, writing down every variable at each step.`
      : untested.length
        ? `Explain ${lineList(untested)} out loud, because this viva didn't test ${untested.length > 1 ? "them" : "it"}.`
        : "Try a harder function, or explain this one to a friend without looking at it.",
  };
}

export function resultText(func: string, attempts: Attempt[], heat: Heatmap, report: Report): string {
  return [
    `Prove It: ${func}`,
    `Understanding: ${heat.score}%`,
    `${heat.tested} of ${heat.testable} testable lines checked`,
    "",
    ...Object.entries(heat.lines).map(([n, { status }]) => `Line ${n}: ${STATUS_WORD[status]}`),
    "",
    report.understands,
    report.gap,
    report.practise,
    "",
    ...attempts.flatMap((a) => (a.belief ? [`${beliefInContext(a)} (${BELIEF_WORD[a.belief.status]})`] : [])),
    ...(attempts.some((a) => a.reasoning === null) ? [UNMARKED] : []),
    DISCLAIMER,
  ].join("\n");
}
