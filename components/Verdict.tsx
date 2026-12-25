"use client";

import { useRef } from "react";
import { BeliefPanel, Source } from "./Belief";
import { StatusTag } from "./CodeSheet";
import { Prose } from "./Prose";
import { Waiting } from "./Waiting";
import type { LineStatus, Question } from "@/lib/engine";
import { UNMARKED, outcome, predicted, splitOf, type Attempt } from "@/lib/viva";

/** The two runs as one path that forks. Everything in it was recorded while running. */
function SplitPicture({ question }: { question: Question }) {
  const split = splitOf(question);
  if (!split) return <p className="break-words">{question.why.text}</p>;
  const { step } = split;
  const lane = (name: string, { line, code }: typeof split.original, result: string, changed: boolean) => (
    <li className="relative flex min-w-0 items-baseline gap-3 pb-1 pl-9 pt-2">
      <span aria-hidden="true" className={`absolute left-3 top-0 h-5 w-5 border-b-2 border-l-2 ${changed ? "border-pen" : "border-ink"}`} />
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-semibold ${changed ? "text-pen" : ""}`}>{name}{line ? ` goes to line ${line}` : " has"}</p>
        <p className="break-words font-mono text-sm font-bold">{code}</p>
      </div>
      <p className="max-w-[45%] shrink-0 break-words font-mono text-sm"><span aria-hidden="true">→ </span><span className="sr-only">and ends with </span>{result}</p>
    </li>
  );
  return (
    <section aria-label="Where the two runs split" data-split-picture>
      <p>
        {step > 1 && <>{step === 2 ? "Step 1 is" : `Steps 1 to ${step - 1} are`} the same. </>}
        <strong>They split at step {step}:</strong>
      </p>
      <ul className="relative mt-1">
        {/* The original's branch runs on past the changed one. */}
        <span aria-hidden="true" className="absolute bottom-10 left-3 top-0 border-l-2 border-ink" />
        {lane("Changed version", split.changed, outcome(question.answerKind, question.answer), true)}
        {lane("Original", split.original, question.originalOutput, false)}
      </ul>
    </section>
  );
}

function TraceTable({ question }: { question: Question }) {
  const { trace, why } = question;
  const box = useRef<HTMLDivElement>(null);
  const showSplit = () => {
    const row = box.current?.querySelector<HTMLElement>("[data-split]");
    if (box.current && row) box.current.scrollTop = row.offsetTop - box.current.clientHeight / 2;
  };
  if (!trace.length) return null;

  return (
    <details onToggle={showSplit} className="border border-rule">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Every step of the changed version</summary>
      <div ref={box} tabIndex={0} role="region" aria-label="Step table" className="relative max-h-64 overflow-y-auto border-t border-rule">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-paper">
            <tr>
              <th scope="col" className="px-3 py-1.5">Step</th>
              <th scope="col" className="px-2 py-1.5">Line</th>
              <th scope="col" className="px-2 py-1.5">Variables before this line runs</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {trace.map((step, i) => {
              const split = why.step === i + 1;
              return (
                <tr
                  key={i}
                  data-split={split || undefined}
                  className={`border-t border-rule align-top ${split ? "font-bold outline-2 -outline-offset-2 outline-pen" : ""}`}
                >
                  <td className="px-3 py-1.5">
                    {i + 1}
                    {split && <span className="block font-sans text-pen">Split</span>}
                  </td>
                  <td className="px-2 py-1.5">{step.line}</td>
                  <td className="break-all px-2 py-1.5">
                    {Object.entries(step.vars).map(([k, v]) => `${k} = ${v}`).join(", ") || "none yet"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {why.step !== null && why.step > trace.length && (
        <p className="border-t border-rule px-3 py-2 text-xs">The split is at step {why.step}, after the last step shown here.</p>
      )}
    </details>
  );
}

const MARK = ["Not there yet", "Partly there", "Clear"];

function Reasoning({ attempt }: { attempt: Attempt }) {
  const { reasoning, feedback, followUp } = attempt;
  if (attempt.marking) return <Waiting>Marking your reasoning…</Waiting>;
  if (reasoning === null) return <p className="text-sm">{UNMARKED}</p>;
  if (!feedback) return null; // skipped with "I'm not sure"
  return (
    <div className="space-y-2 border-l-4 border-ink pl-3">
      <Source of="ai" />
      <p className="font-semibold">Your reasoning: {MARK[reasoning]}</p>
      <p className="break-words"><Prose>{feedback}</Prose></p>
      {followUp?.answer && (
        <>
          <p className="break-words"><span className="font-semibold">Follow-up:</span> <Prose>{followUp.question}</Prose></p>
          <p className="break-words"><span className="font-semibold">You answered:</span> {followUp.answer}</p>
          {followUp.status === "marking" && <Waiting>Marking your answer…</Waiting>}
          <p className="break-words">
            {followUp.status === "done" && <Prose>{followUp.feedback ?? ""}</Prose>}
            {followUp.status === "unmarked" && "Your follow-up wasn't marked this time, so your mark stays the same."}
          </p>
        </>
      )}
    </div>
  );
}

/** Prediction against reality for one question. Used in the reveal and when reopening a line. */
export function Verdict({ attempt, status }: { attempt: Attempt; /** The colour its line has just been given. */ status?: LineStatus }) {
  const { question } = attempt;
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-[1fr_1fr_1.4fr] items-stretch border-2 border-ink">
        <div className="min-w-0 p-2.5 sm:p-3">
          <dt className="text-sm">Original</dt>
          <dd className="break-words font-mono text-lg">{question.originalOutput}</dd>
        </div>
        <div className="min-w-0 border-l border-ink/30 p-2.5 sm:p-3">
          <dt className="text-sm">You said</dt>
          <dd className={`break-words font-mono text-lg ${attempt.given && !attempt.correct ? "line-through decoration-pen decoration-2" : ""}`}>{predicted(attempt)}</dd>
        </div>
        <div className="min-w-0 bg-ink p-2.5 text-paper sm:p-3">
          <dt className="text-sm">Actual result</dt>
          <dd data-actual className={`break-words font-mono font-bold leading-tight ${outcome(question.answerKind, question.answer).length > 8 ? "text-lg" : "text-4xl"}`}>{outcome(question.answerKind, question.answer)}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Source of="run" />
        {status && status !== "untested" && (
          <p aria-live="polite" className={`flex items-center gap-1.5 px-2 py-0.5 text-sm bg-${status}`}>
            Line {question.line} is now <StatusTag status={status} />
          </p>
        )}
      </div>
      {question.trap && <p className="font-semibold">This change was a trap: the output stays the same.</p>}
      <SplitPicture question={question} />
      <TraceTable question={question} />
      <div aria-live="polite">
        <Reasoning attempt={attempt} />
      </div>
      <div aria-live="polite">
        {attempt.searching && <Waiting>Looking for the idea behind your answer…</Waiting>}
        {attempt.belief && <BeliefPanel attempt={attempt} belief={attempt.belief} />}
      </div>
    </div>
  );
}
