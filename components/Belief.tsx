"use client";

import { createContext, use, useState } from "react";
import { Prose } from "./Prose";
import { BELIEF_MESSAGE, predicted, type Attempt, type Belief } from "@/lib/viva";

/** In a repo viva the code isn't "yours" in the same sense. */
export const RunLabel = createContext("Verified by running your code");

/** Says where a statement comes from: a model's opinion, a real run, or the import graph. */
export function Source({ of }: { of: "ai" | "run" | "graph" | "lines" | "page" }) {
  const run = use(RunLabel);
  const text = { ai: "AI examiner", lines: "Marked by AI against these lines", page: "Marked by AI against this page", graph: "Verified from the import graph", run }[of];
  const isAi = of === "ai" || of === "lines" || of === "page";
  return (
    <p className={`w-fit border px-2 py-0.5 text-xs font-semibold ${isAi ? "border-dashed border-ink" : "border-ink bg-ink text-paper"}`}>
      {text}
    </p>
  );
}

function Version({ title, line, code }: { title: string; line: number; code: string }) {
  return (
    <div className="min-w-0 p-3">
      <dt className="text-sm">{title}</dt>
      <dd className="mt-1 flex gap-2 font-mono text-sm">
        <span className="select-none text-ink/65" aria-label={`Line ${line}`}>{line}</span>
        <code className="min-w-0 break-words font-bold">{code}</code>
      </dd>
    </div>
  );
}

/** The matched theory and, once answered, how its test went. */
export function BeliefPanel({ attempt, belief }: { attempt: Attempt; belief: Belief }) {
  const { test, answer } = belief;
  return (
    <section aria-label="The program in your head" className="space-y-3 border-2 border-ink p-4">
      <h3 className="font-display text-xl font-bold">The program in your head</h3>
      <dl className="grid divide-y divide-rule border border-rule sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        <Version title="What the code says" line={belief.line} code={belief.before} />
        <Version title="What you seem to think it says" line={belief.line} code={belief.after} />
      </dl>
      <Source of="ai" />
      <p className="break-words">
        You seem to think: <span className="font-semibold"><Prose>{belief.misconception}</Prose></span>
      </p>
      <Source of="run" />
      <p className="break-words">
        AI proposed this. We ran it, and it gives exactly your answer:{" "}
        <code className="font-mono font-bold">{predicted(attempt)}</code>.
      </p>
      {test && answer !== undefined && (
        <div className="space-y-1 border-t border-rule pt-3">
          <p className="break-words">
            <code className="font-mono">{test.call}</code> returns <code className="font-mono font-bold">{test.answer}</code>. You
            answered <code className="font-mono font-bold">{answer}</code>.
          </p>
          <p className="font-semibold">{BELIEF_MESSAGE[belief.status]}</p>
        </div>
      )}
    </section>
  );
}

type TestProps = { call: string; line: number; onAnswer: (answer: string) => Promise<boolean>; onSkip: () => void };

/** The second question. It never receives what the believed program would return. */
export function BeliefTestForm({ call, line, onAnswer, onSkip }: TestProps) {
  const [answer, setAnswer] = useState("");
  const [state, setState] = useState<"" | "busy" | "failed">("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!answer.trim() || state === "busy") return;
        setState("busy");
        if (!(await onAnswer(answer.trim()))) setState("failed");
      }}
      className="space-y-3"
    >
      <label htmlFor="belief-test" className="block break-words font-semibold">
        Let&apos;s test that. What does the code return for <code className="font-mono">{call}</code>?
      </label>
      <p id="belief-test-help" className="text-sm">Use the changed version, with the red-pen change on line {line}.</p>
      <input
        id="belief-test"
        required
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        maxLength={600}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        aria-describedby="belief-test-help"
        className="block w-full border border-ink/60 px-3 py-2 font-mono text-base"
      />
      {state === "failed" && <p role="alert" className="font-medium text-pen">Python didn&apos;t answer. Your answer is still here, so try again.</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={state === "busy"} className="button-plain">Check my answer</button>
        <button type="button" onClick={onSkip} className="min-h-11 px-2 underline">Skip</button>
      </div>
    </form>
  );
}
