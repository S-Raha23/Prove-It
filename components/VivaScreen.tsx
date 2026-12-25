"use client";

import { useEffect, useRef, useState } from "react";
import { getEngine, type AnswerKind } from "@/lib/engine";
import { errorText, isUnsure, outcome, predicted, toResults, type Attempt, type Heatmap, type Viva } from "@/lib/viva";
import { CodeSheet } from "./CodeSheet";
import { Verdict } from "./Verdict";

const FULL_VIVA = 5;
const MIN_REASON = 10;

type Props = { viva: Viva; onFinish: (attempts: Attempt[], heat: Heatmap) => void };

export function VivaScreen({ viva, onFinish }: Props) {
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

  const question = viva.questions[index];
  const attempt = attempts[index]; // set once this question has been revealed
  const revealed = Boolean(attempt);

  useEffect(() => heading.current?.focus(), [index, revealed]);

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
      const next: Attempt = { question, given, reason: reason.trim(), correct, reasoning: given ? null : 0 };
      const all = [...attempts, next];
      const marked = await engine.heatmap({ results: toResults(all), testableLines: [] });
      if (!marked.ok) throw new Error(marked.error);
      setHeat(marked.lines);
      setAttempts(all);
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
      const final = await getEngine().heatmap({ results: toResults(attempts), testableLines: viva.testableLines });
      if (!final.ok) throw new Error(final.error);
      return onFinish(attempts, final);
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
  const verdictTitle = !attempt?.given ? "Here is what happens" : attempt.correct ? "You predicted it" : "Not what happened";

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-10 pt-4 sm:pt-8">
      <div className="mb-3 flex items-baseline justify-between gap-4 text-sm">
        <p className="font-display text-lg font-bold text-pen">Prove It</p>
        <p>Question {index + 1} of {total}</p>
      </div>
      {index === 0 && total < FULL_VIVA && (
        <p className="mb-3 text-sm">
          This code gave {total === 1 ? "1 good question" : `${total} good questions`}, so your viva is short. For more,
          try another example input next time.
        </p>
      )}

      <div className="grid items-start gap-5 md:grid-cols-2 md:gap-8">
        <CodeSheet
          source={viva.source}
          change={question}
          heat={heat}
          sweep={attempt && { line: question.line, id: question.id }}
          compactTags
          className="sticky top-0 z-20 max-h-[38dvh] md:top-6 md:max-h-[calc(100dvh-3rem)]"
        />

        <div className="min-w-0">
          <h1
            ref={revealed ? undefined : heading}
            tabIndex={-1}
            className={`scroll-mt-[42dvh] break-words font-display font-bold outline-none md:scroll-mt-6 ${revealed ? "text-base" : "text-xl sm:text-2xl"}`}
          >
            I changed line {question.line}. What does <code className="font-mono text-[0.9em]">{question.call}</code> return now?
          </h1>
          <p className="mt-2 break-words">
            The original returns <code className="font-mono font-bold">{question.originalOutput}</code>.
          </p>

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
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={busy} className="button-main">Run it and see</button>
                <button type="button" disabled={busy} onClick={() => mark(true)} className="button-plain">I&apos;m not sure</button>
              </div>
            </form>
          ) : (
            <section aria-labelledby="verdict" className="mt-5 space-y-4">
              <h2
                id="verdict"
                ref={heading}
                tabIndex={-1}
                className="scroll-mt-[42dvh] font-display text-2xl font-bold outline-none md:scroll-mt-6"
              >
                {verdictTitle}
              </h2>
              <Verdict key={question.id} attempt={attempt} />
              {problem && <p role="alert" className="border-l-4 border-pen pl-3 font-medium">{problem}</p>}
              <button type="button" onClick={advance} disabled={busy} className="button-main">
                {index + 1 < total ? "Next question" : "See my result"}
              </button>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
