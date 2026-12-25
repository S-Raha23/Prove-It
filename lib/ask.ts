// Browser side of the AI routes. Every failure becomes null, so callers use their fallback.
import type { BeliefCandidate, FunctionInfo, Question } from "./engine";
import type { Call } from "./flow";
import type { Component, MapRequest } from "./repo";
import type { PageDraft, WebPage } from "./page";
import { isAboutPage, TYPE_NAME, answerText, markText, codesOf, nameOf, type Code, type Evidence, type RepoAnswer, type RepoQuestion, type RepoReport, type WrittenQuestion, type WrittenType } from "./questions";
import { outcome, predicted, type Attempt, type Report } from "./viva";

const WAIT_MS = 22_000; // the server allows 8 seconds for the main model and 12 for the fallback
const QUESTIONS_WAIT_MS = 58_000;

async function post<T>(path: string, body: unknown, wait = WAIT_MS): Promise<T | null> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(wait),
    });
    const reply = (await response.json()) as T & { ok: boolean };
    return reply.ok ? reply : null;
  } catch {
    return null;
  }
}

export function drawMap(request: MapRequest) {
  return post<{ summary: string; components: Component[] }>("/api/repo-map", request, 46_000);
}

export async function suggestInputs(source: string, fn: FunctionInfo): Promise<string[]> {
  return (await post<{ inputs: string[] }>("/api/inputs", { source, func: fn.name, args: fn.args }))?.inputs ?? [];
}

/** The few steps around the split, which is all the examiner needs. */
function shortTrace({ trace, why }: Question): string {
  const middle = Math.min(why.step ?? 1, trace.length);
  const from = Math.max(0, middle - 5);
  return trace
    .slice(from, from + 10)
    .map((s, i) => `step ${from + i + 1}, line ${s.line}: ${Object.entries(s.vars).map(([k, v]) => `${k} = ${v}`).join(", ")}`)
    .join("\n")
    .slice(0, 4_000);
}

export type Judgement = { reasoning: 0 | 1 | 2; evidence: string; feedback: string; followUp: string | null };

export function judge(source: string, attempt: Attempt, followUp?: { question: string; answer: string }) {
  const q = attempt.question;
  return post<Judgement>("/api/judge", {
    source,
    question: {
      line: q.line,
      before: q.before,
      after: q.after,
      call: q.call,
      originalOutput: q.originalOutput,
      actual: q.answerKind === "value" ? `returns ${q.answer}` : outcome(q.answerKind, q.answer),
      why: q.why.text,
      trace: shortTrace(q),
    },
    prediction: predicted(attempt),
    correct: attempt.correct,
    reason: attempt.reason,
    ...(followUp && { followUpQuestion: followUp.question, followUpAnswer: followUp.answer }),
  });
}

export function proposeBeliefs(viva: { source: string; func: string }, attempt: Attempt, failed?: BeliefCandidate[]) {
  const q = attempt.question;
  return post<{ candidates: BeliefCandidate[]; inputs: string[]; final: boolean }>("/api/belief", {
    source: viva.source,
    program: q.mutantSource,
    func: viva.func,
    input: q.input,
    actual: outcome(q.answerKind, q.answer),
    prediction: predicted(attempt),
    reason: attempt.reason,
    ...(failed && { failed: failed.map(({ line, replacement }) => ({ line, replacement })) }),
  });
}

export function writeReport(source: string, attempts: Attempt[]) {
  return post<Report>("/api/report", {
    source,
    results: attempts.map((a) => ({
      line: a.question.line,
      before: a.question.before,
      after: a.question.after,
      call: a.question.call,
      predicted: predicted(a),
      actual: outcome(a.question.answerKind, a.question.answer),
      correct: a.correct,
      reasoning: a.reasoning,
      reason: a.reason,
      ...(a.belief && { belief: { line: a.belief.line, misconception: a.belief.misconception, status: a.belief.status } }),
    })),
  });
}

// ---------- the repo viva ----------

export type Place = { type: WrittenType; component: number; focus: string; spots: { file: number; line: number }[] };

export function choosePlaces(files: MapRequest["files"], components: Component[], calls: Call[], want: number) {
  const index = new Map(files.map((f, i) => [f.path, i]));
  return post<{ places: Place[] }>(
    "/api/repo-questions",
    { step: "choose", files, components: components.map(({ name, purpose, files: list }) => ({ name, purpose, files: list.map((f) => index.get(f)) })), calls: calls.map((c) => [c.from, c.fromLine, c.to, c.toLine]), want },
    QUESTIONS_WAIT_MS,
  );
}

export type Written = {
  place: number;
  question: string;
  answer: string;
  evidence: Evidence[];
  edit?: { line: number; replacement: string };
};

export function writeQuestions(repo: string, summary: string, places: { type: string; component: string; focus: string; excerpts: Code[] }[], need: number) {
  return post<{ questions: Written[] }>(
    "/api/repo-questions",
    { step: "write", repo, summary, need, places: places.map((p) => ({ ...p, excerpts: p.excerpts.map(({ file, start, lines }) => ({ file, start, code: lines.join("\n") })) })) },
    QUESTIONS_WAIT_MS,
  );
}

export function judgeWritten(q: WrittenQuestion, reason: string, followUp?: { question: string; answer: string }) {
  return post<Judgement & { seems: string | null }>("/api/repo-judge", {
    type: q.type,
    question: q.question,
    code: isAboutPage(q) ? q.passage : codesOf(q).map((c) => `${c.file}\n${c.lines.map((l, i) => `${c.start + i}| ${l}`).join("\n")}`).join("\n\n"),
    ...(q.type === "change" && { changed: q.edit }),
    reference: q.answer,
    reason,
    ...(followUp && { followUpQuestion: followUp.question, followUpAnswer: followUp.answer }),
  });
}

// ---------- the website viva ----------

const NO_ANSWER = "We couldn't read that page just now. Wait a moment and try again.";

/** The page, or a message saying why it can't be read. */
export async function readWebPage(url: string, signal: AbortSignal): Promise<{ page: WebPage } | { error: string }> {
  try {
    const response = await fetch("/api/page", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }), signal: AbortSignal.any([signal, AbortSignal.timeout(14_000)]) });
    const reply = (await response.json()) as { ok: boolean; page?: WebPage; error?: string };
    return reply.ok && reply.page ? { page: reply.page } : { error: reply.error ?? NO_ANSWER };
  } catch {
    return { error: NO_ANSWER };
  }
}

export async function writePageQuestions(page: WebPage, ask: string[], want: number): Promise<PageDraft[]> {
  const sections = page.headings.map(({ id, title, text }) => ({ id, title, text }));
  return (await post<{ questions: PageDraft[] }>("/api/page-questions", { title: page.title, sections, ask, want }, QUESTIONS_WAIT_MS))?.questions ?? [];
}

/** AI's pick of the next question, as an index into `remaining`. */
export async function pickNext(components: Component[], last: RepoAnswer, remaining: RepoQuestion[]): Promise<number | null> {
  if (remaining.length < 2) return null;
  const reply = await post<{ next: number }>(
    "/api/repo-next",
    {
      weakness: [`Question: ${last.question.question}`, `Student: ${answerText(last)}`, `Feedback: ${last.feedback ?? ""}`, last.seems ?? ""].join("\n").slice(0, 2_500),
      remaining: remaining.map((q) => ({ type: TYPE_NAME[q.type], component: nameOf(components, q.component), question: q.question.slice(0, 600) })),
    },
    12_000,
  );
  return reply?.next ?? null;
}

export function writeRepoReport(components: Component[], answers: RepoAnswer[]) {
  return post<RepoReport>("/api/repo-report", {
    results: answers.map((a) => ({
      type: TYPE_NAME[a.question.type],
      component: nameOf(components, a.question.component),
      question: a.question.question.slice(0, 800),
      truth: a.question.answer.slice(0, 800),
      answer: answerText(a).slice(0, 1_500),
      mark: markText(a),
      seems: (a.seems ?? "").slice(0, 400),
    })),
  });
}
