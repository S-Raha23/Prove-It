"use client";

import { useRef, useState } from "react";
import { BeliefPanel, Source } from "./Belief";
import { Waiting } from "./Waiting";
import type { Question } from "@/lib/engine";
import { UNMARKED, outcome, predicted, type Attempt } from "@/lib/viva";

function TraceTable({ question }: { question: Question }) {
  const { trace, why } = question;
  // Only mounted after an interaction, so window exists. Closed at first on phones.
  const [openAtFirst] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  const box = useRef<HTMLDivElement>(null);
  const showSplit = () => {
    const row = box.current?.querySelector<HTMLElement>("[data-split]");
    if (box.current && row) box.current.scrollTop = row.offsetTop - box.current.clientHeight / 2;
  };
  if (!trace.length) return null;

  return (
    <details open={openAtFirst} onToggle={showSplit} className="border border-rule">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Steps of the changed version</summary>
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
      <p className="break-words">{feedback}</p>
      {followUp?.answer && (
        <>
          <p className="break-words"><span className="font-semibold">Follow-up:</span> {followUp.question}</p>
          <p className="break-words"><span className="font-semibold">You answered:</span> {followUp.answer}</p>
          {followUp.status === "marking" && <Waiting>Marking your answer…</Waiting>}
          <p className="break-words">
            {followUp.status === "done" && followUp.feedback}
            {followUp.status === "unmarked" && "Your follow-up wasn't marked this time, so your mark stays the same."}
          </p>
        </>
      )}
    </div>
  );
}

/** Prediction against reality for one question. Used in the reveal and when reopening a line. */
export function Verdict({ attempt }: { attempt: Attempt }) {
  const { question } = attempt;
  return (
    <div className="space-y-4">
      <Source of="run" />
      <dl className="grid grid-cols-2 border border-rule">
        <div className="min-w-0 border-r border-rule p-3">
          <dt className="text-sm">You predicted</dt>
          <dd className="break-words font-mono text-lg">{predicted(attempt)}</dd>
        </div>
        <div className="min-w-0 p-3">
          <dt className="text-sm">What happened</dt>
          <dd className="break-words font-mono text-lg font-bold">{outcome(question.answerKind, question.answer)}</dd>
        </div>
      </dl>
      {question.trap && <p className="font-semibold">This change was a trap: the output stays the same.</p>}
      <p className="break-words">{question.why.text}</p>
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
