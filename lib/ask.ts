// Browser side of the AI routes. Every failure becomes null, so callers use their fallback.
import type { BeliefCandidate, FunctionInfo, Question } from "./engine";
import type { Component, MapRequest } from "./repo";
import { outcome, predicted, type Attempt, type Report } from "./viva";

const WAIT_MS = 22_000; // the server allows 8 seconds for the main model and 12 for the fallback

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
