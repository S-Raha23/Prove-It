"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { getEngine, type AnswerKind, type BeliefCandidate } from "@/lib/engine";
import { judge, proposeBeliefs } from "@/lib/ask";
import { diffLine, errorText, isUnsure, outcome, predicted, raiseMark, toResults, type Attempt, type Belief, type Heatmap, type Viva } from "@/lib/viva";
import { BeliefTestForm } from "./Belief";
import { Prose } from "./Prose";
import { CodeSheet } from "./CodeSheet";
import { Verdict } from "./Verdict";
import { Waiting } from "./Waiting";

const FULL_VIVA = 5;
const MIN_REASON = 10;
const LONGEST_WAIT_MS = 27_000; // for unfinished AI work before showing the result

export function FollowUp({ question, onAnswer, onSkip }: { question: string; onAnswer: (answer: string) => void; onSkip: () => void }) {
  const [answer, setAnswer] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (answer.trim()) onAnswer(answer.trim());
      }}
      className="space-y-3"
    >
      <label htmlFor="follow-up" className="block break-words font-semibold">One follow-up: <Prose>{question}</Prose></label>
      <textarea
        id="follow-up"
        required
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        rows={2}
        maxLength={600}
        className="block w-full border border-ink/60 px-3 py-2 text-base"
      />
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="button-plain">Answer</button>
        <button type="button" onClick={onSkip} className="min-h-11 px-2 underline">Skip</button>
      </div>
    </form>
  );
}

/** Set when this is one question of a repo viva. */
export type Embed = { header: ReactNode; intro: ReactNode; /** Shown once answered. */ link: ReactNode; label: string; start: number; end: number; next: string };

type Props = { viva: Viva; embed?: Embed; onFinish: (attempts: Attempt[], heat: Heatmap) => void };

export function VivaScreen({ viva, embed, onFinish }: Props) {
  const total = viva.questions.length;
  const [index, setIndex] = useState(0);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [heat, setHeat] = useState<Heatmap["lines"]>({});
  const [kind, setKind] = useState<AnswerKind | null>(null);
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState<{ answer?: string; reason?: string }>({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const valueField = useRef<HTMLInputElement>(null);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  // Marks can arrive after the student has moved on, so async code reads the latest attempts here.
  const latest = useRef<Attempt[]>([]);
  const marking = useRef(new Set<Promise<void>>());

  const question = viva.questions[index];
  const attempt = attempts[index]; // set once this question has been revealed
  const revealed = Boolean(attempt);

  useEffect(() => heading.current?.focus(), [index, revealed]);

  function save(all: Attempt[]) {
    latest.current = all;
    setAttempts(all);
  }

  async function update(at: number, change: Partial<Attempt>) {
    save(latest.current.map((a, i) => (i === at ? { ...a, ...change } : a)));
    if (change.reasoning === undefined) return;
    try {
      const marked = await getEngine().heatmap({ results: toResults(latest.current), testableLines: [] });
      if (marked.ok) setHeat(marked.lines);
    } catch {
      // The colours catch up at the next question; the result is always recalculated.
    }
  }

  /** Runs AI marking beside the viva; the result page waits for whatever is unfinished. */
  function inBackground(work: () => Promise<void>) {
    const job = work().finally(() => marking.current.delete(job));
    marking.current.add(job);
  }

  async function markReasoning(at: number, answered: Attempt) {
    const reply = await judge(viva.source, answered);
    await update(at, {
      marking: false,
      // The test question may have been answered before this mark arrived.
      reasoning: reply ? (latest.current[at].belief?.status === "fixed" ? raiseMark(reply.reasoning, 2) : reply.reasoning) : null,
      feedback: reply?.feedback,
      followUp: reply?.followUp ? { question: reply.followUp, status: "open" } : undefined,
    });
  }

  /** AI proposes programs that would explain a wrong answer; only one that really gives that answer is kept. */
  async function findBelief(at: number, answered: Attempt) {
    let belief: Belief | undefined;
    const { question: q, given } = answered;
    try {
      let failed: BeliefCandidate[] | undefined;
      for (let round = 0; given && round < 2 && !belief; round++) {
        const proposed = await proposeBeliefs(viva, answered, failed);
        if (!proposed) break;
        const known = viva.questions.map((other) => other.input);
        const found = await getEngine().belief({
          program: q.mutantSource,
          func: viva.func,
          input: q.input,
          givenKind: given.kind,
          given: given.text,
          candidates: proposed.candidates,
          inputs: [...new Set([...proposed.inputs, ...known])],
        });
        if (!found.ok) break;
        if (found.match) belief = { ...found.match, status: "unclear" };
        if (proposed.final) break; // the fallback model has already had its one try
        failed = proposed.candidates;
      }
    } catch {
      // A proposal hung Python. It restarts by itself, and the normal follow-up takes over.
    }
    await update(at, { searching: false, belief });
  }

  /** Execution marks the test. False means Python could not answer. */
  async function answerTest(at: number, answer: string): Promise<boolean> {
    const { belief } = latest.current[at];
    if (!belief?.test) return false;
    const { answerKind, answer: right, beliefAnswer } = belief.test;
    try {
      const matches = async (expected: string) => {
        const checked = await getEngine().check({ answerKind, answer: expected, givenKind: "value", given: answer });
        if (!checked.ok) throw new Error(checked.error);
        return checked.correct;
      };
      const status = (await matches(right)) ? "fixed" : (await matches(beliefAnswer)) ? "confirmed" : "unclear";
      const now = latest.current[at];
      await update(at, {
        belief: { ...belief, answer, status },
        // If the reason is still being marked, markReasoning adds this when the mark arrives.
        ...(status === "fixed" && !now.marking && { reasoning: raiseMark(now.reasoning, 2) }),
      });
      return true;
    } catch {
      return false;
    }
  }

  async function answerFollowUp(at: number, answer: string) {
    const answered = latest.current[at];
    const asked = answered.followUp;
    if (asked?.status !== "open") return;
    void update(at, { followUp: { ...asked, answer, status: "marking" } });
    const reply = await judge(viva.source, answered, { question: asked.question, answer });
    if (!reply) return update(at, { followUp: { ...asked, answer, status: "unmarked" } });
    await update(at, {
      reasoning: raiseMark(answered.reasoning, reply.reasoning),
      followUp: { ...asked, answer, status: "done", feedback: reply.feedback },
    });
  }

  async function mark(skipped: boolean) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const engine = getEngine();
      const given = skipped || !kind ? null : { kind, text: kind === "value" ? value.trim() : "" };
      let correct = false;
      if (given) {
        const checked = await engine.check({
          answerKind: question.answerKind,
          answer: question.answer,
          givenKind: given.kind,
          given: given.text,
        });
        if (!checked.ok) throw new Error(checked.error);
        correct = checked.correct;
      }
      const next: Attempt = { question, given, reason: reason.trim(), correct, reasoning: given ? null : 0, marking: given !== null, searching: given !== null && !correct };
      const all = [...latest.current, next];
      const marked = await engine.heatmap({ results: toResults(all), testableLines: [] });
      if (!marked.ok) throw new Error(marked.error);
      setHeat(marked.lines);
      save(all);
      if (given) inBackground(() => markReasoning(all.length - 1, next));
      if (next.searching) inBackground(() => findBelief(all.length - 1, next));
    } catch (e) {
      setProblem(`${errorText(e)} Your answer is still here, so you can press the button again.`);
    }
    setBusy(false);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (isUnsure(reason)) return void mark(true);
    const next = {
      answer: !kind ? "Choose what happens first." : kind === "value" && !value.trim() ? "Type the value it returns." : undefined,
      reason: reason.trim().length < MIN_REASON ? `Write at least ${MIN_REASON} characters, or press "I'm not sure".` : undefined,
    };
    setMissing(next);
    if (next.answer) valueField.current?.focus();
    else if (next.reason) reasonField.current?.focus();
    else void mark(false);
  }

  async function advance() {
    setProblem("");
    if (index + 1 < total) {
      setKind(null);
      setValue("");
      setReason("");
      setMissing({});
      setIndex(index + 1);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await Promise.race([Promise.allSettled([...marking.current]), new Promise((r) => setTimeout(r, LONGEST_WAIT_MS))]);
      const done = latest.current.map((a) => ({ ...a, marking: false, searching: false }));
      const final = await getEngine().heatmap({ results: toResults(done), testableLines: viva.testableLines });
      if (!final.ok) throw new Error(final.error);
      return onFinish(done, final);
    } catch (e) {
      setProblem(`${errorText(e)} Your answers are safe, so you can press the button again.`);
    }
    setBusy(false);
  }

  const option = (k: AnswerKind) => ({
    type: "radio" as const,
    name: "outcome",
    checked: kind === k,
    onChange: () => setKind(k),
    className: "size-5 shrink-0 accent-ink",
  });
  // A small change is also said in words, because one struck-out character is easy to misread.
  const { removed, added } = diffLine(question.before, question.after);
  const short = [removed, added].every((s) => s.trim() && s.trim().length <= 12);
  const verdictTitle = !attempt?.given ? "Here is what happens" : attempt.correct ? "You predicted it" : "Your prediction missed";

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-10 pt-4 sm:pt-8">
      {embed?.header ?? (
        <div className="mb-3 flex items-baseline justify-between gap-4 text-sm">
          <p className="font-display text-lg font-bold text-pen">Prove It</p>
          <p>Question {index + 1} of {total}</p>
        </div>
      )}
      {!embed && index === 0 && total < FULL_VIVA && (
        <p className="mb-3 text-sm">
          This code gave {total === 1 ? "1 good question" : `${total} good questions`}, so your viva is short. For more,
          try another example input next time.
        </p>
      )}

      <div className="grid items-start gap-5 md:grid-cols-2 md:gap-8">
        <CodeSheet
          source={embed ? viva.source.split("\n").slice(embed.start - 1, embed.end).join("\n") : viva.source}
          first={embed?.start}
          label={embed?.label}
          change={question}
          heat={heat}
          sweep={attempt && { line: question.line, id: question.id }}
          className="sticky top-0 z-20 max-h-[38dvh] md:top-6 md:max-h-[calc(100dvh-3rem)]"
        />

        <div className="min-w-0">
          {embed?.intro}
          <h1
            ref={revealed ? undefined : heading}
            tabIndex={-1}
            className={`scroll-mt-[42dvh] break-words font-display font-bold outline-none md:scroll-mt-6 ${revealed ? "text-base" : "text-xl sm:text-2xl"}`}
          >
            I changed line {question.line}{short && <>: <code className="font-mono text-[0.9em]">{removed.trim()}</code> became <code className="font-mono text-[0.9em]">{added.trim()}</code></>}. What does <code className="font-mono text-[0.9em]">{question.call}</code> return now?
          </h1>
          {!revealed && (
            <p className="mt-2 break-words">
              The original returns <code className="font-mono font-bold">{question.originalOutput}</code>.
            </p>
          )}

          <p aria-live="polite" className="sr-only">
            {attempt &&
              `${verdictTitle}. You predicted: ${predicted(attempt)}. What happened: ${outcome(question.answerKind, question.answer)}.`}
          </p>

          {!attempt ? (
            <form onSubmit={submit} noValidate className="mt-5 space-y-5">
              <fieldset className="min-w-0" aria-describedby={missing.answer ? "answer-missing" : undefined}>
                <legend className="font-semibold">Your prediction</legend>
                <div className="mt-2 space-y-1">
                  <div className="flex min-h-11 items-center gap-3">
                    <input id="returns" {...option("value")} />
                    <label htmlFor="returns" className="shrink-0">It returns</label>
                    <input
                      ref={valueField}
                      aria-label="The value it returns"
                      value={value}
                      onFocus={() => kind === null && setKind("value")}
                      onChange={(e) => {
                        setValue(e.target.value);
                        setKind("value");
                      }}
                      maxLength={600}
                      spellCheck={false}
                      autoCapitalize="off"
                      autoComplete="off"
                      className="w-full min-w-0 flex-1 border border-ink/60 px-3 py-2 font-mono text-base"
                    />
                  </div>
                  <label className="flex min-h-11 items-center gap-3"><input {...option("error")} /> It raises an error</label>
                  <label className="flex min-h-11 items-center gap-3"><input {...option("timeout")} /> It never finishes</label>
                </div>
                {missing.answer && <p id="answer-missing" role="alert" className="font-medium text-pen">{missing.answer}</p>}
              </fieldset>

              <div>
                <label htmlFor="why" className="font-semibold">Why?</label>
                <textarea
                  id="why"
                  ref={reasonField}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  maxLength={600}
                  placeholder="Say what happens step by step"
                  aria-describedby={missing.reason ? "why-missing" : undefined}
                  className="mt-1 block w-full border border-ink/60 px-3 py-2 text-base placeholder:text-ink/65"
                />
                {missing.reason && <p id="why-missing" role="alert" className="font-medium text-pen">{missing.reason}</p>}
              </div>

              {problem && <p role="alert" className="border-l-4 border-pen pl-3 font-medium">{problem}</p>}
              {busy && <Waiting>Running it…</Waiting>}
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={busy} className="button-main">Run it and see</button>
                <button type="button" disabled={busy} onClick={() => mark(true)} className="button-plain">I&apos;m not sure</button>
              </div>
            </form>
          ) : (
            <section aria-labelledby="verdict" className="mt-3 space-y-4">
              <h2
                id="verdict"
                ref={heading}
                tabIndex={-1}
                className="scroll-mt-[42dvh] font-display text-2xl font-bold outline-none md:scroll-mt-6"
              >
                {verdictTitle}
              </h2>
              <Verdict key={question.id} attempt={attempt} status={heat[question.line]?.status} />
              {embed?.link}
              {attempt.belief?.test && attempt.belief.answer === undefined && !attempt.belief.skipped && !busy && (
                <BeliefTestForm
                  key={`test-${question.id}`}
                  call={attempt.belief.test.call}
                  line={question.line}
                  onAnswer={(answer) => answerTest(index, answer)}
                  onSkip={() => update(index, { belief: { ...attempt.belief!, skipped: true } })}
                />
              )}
              {attempt.followUp?.status === "open" && !attempt.searching && !attempt.belief?.test && !busy && (
                <FollowUp
                  key={`follow-up-${question.id}`}
                  question={attempt.followUp.question}
                  onAnswer={(answer) => inBackground(() => answerFollowUp(index, answer))}
                  onSkip={() => update(index, { followUp: { question: attempt.followUp!.question, status: "skipped" } })}
                />
              )}
              {problem && <p role="alert" className="border-l-4 border-pen pl-3 font-medium">{problem}</p>}
              {busy && <Waiting>{embed ? "Finishing the marking…" : "Preparing your result…"}</Waiting>}
              <button type="button" onClick={advance} disabled={busy} className="button-main">
                {index + 1 < total ? "Next question" : (embed?.next ?? "See my result")}
              </button>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
