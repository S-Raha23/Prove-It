"use client";

import { useEffect, useRef, useState } from "react";
import { BELIEF_WORD, DISCLAIMER, UNMARKED, beliefInContext, fallbackReport, resultText, type Attempt, type Heatmap, type Report, type Viva } from "@/lib/viva";
import { Source } from "./Belief";
import { Prose } from "./Prose";
import { CodeSheet, PenChange } from "./CodeSheet";
import { Verdict } from "./Verdict";
import { Waiting } from "./Waiting";

type Props = {
  viva: Viva;
  attempts: Attempt[];
  heat: Heatmap;
  /** undefined while AI is writing it, null if it could not. */
  report?: Report | null;
  onRetry: () => void; onNewCode: () => void;
};

export function ResultScreen({ viva, attempts, heat, report: written, onRetry, onNewCode }: Props) {
  const [open, setOpen] = useState<number | null>(null);
  const [copied, setCopied] = useState<"" | "yes" | "failed">("");
  const title = useRef<HTMLHeadingElement>(null);
  const detail = useRef<HTMLHeadingElement>(null);
  const report = written ?? fallbackReport(attempts, heat);
  const believed = attempts.filter((a) => a.belief);
  const text = resultText(viva.func, attempts, heat, report);

  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus();
  }, []);
  useEffect(() => detail.current?.focus(), [open]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-10 pt-4 sm:pt-8">
      <p className="font-display text-lg font-bold text-pen">Prove It</p>
      <h1 ref={title} tabIndex={-1} className="mt-1 font-display text-3xl font-bold outline-none sm:text-5xl">
        Understanding: {heat.score}%
      </h1>
      <p className="mt-1 text-lg">{heat.tested} of {heat.testable} testable lines checked</p>

      <div className="mt-5 grid items-start gap-6 md:grid-cols-[3fr_2fr] md:gap-8">
        <div className="min-w-0">
          <CodeSheet source={viva.source} heat={heat.lines} selected={open} onSelect={(n) => setOpen(open === n ? null : n)} />
          <p className="mt-2 text-sm">Choose a tested line to see its question again.</p>
        </div>

        <div className="min-w-0 space-y-6">
          {open !== null && (
            <section aria-labelledby="detail" className="space-y-6 border-b border-ink pb-6">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id="detail" key={open} ref={detail} tabIndex={-1} className="scroll-mt-4 font-display text-xl font-bold outline-none">
                  Line {open}
                </h2>
                <button type="button" onClick={() => { setOpen(null); title.current?.focus(); }} className="min-h-11 px-2 underline">
                  Close
                </button>
              </div>
              {attempts.filter((a) => a.question.line === open).map((a) => (
                  <div key={a.question.id} className="space-y-4">
                    <p className="break-words font-mono text-sm">
                      <PenChange change={a.question} plain={false} />
                    </p>
                    <p className="break-words">
                      What does <code className="font-mono">{a.question.call}</code> return now? The original returns{" "}
                      <code className="font-mono font-bold">{a.question.originalOutput}</code>.
                    </p>
                    {a.reason && <p className="break-words"><span className="font-semibold">You wrote:</span> {a.reason}</p>}
                    <Verdict attempt={a} />
                  </div>
              ))}
            </section>
          )}

          {believed.length > 0 && (
            <section aria-label="What we learned about your thinking" className="space-y-3 border-2 border-ink p-4">
              <h2 className="font-display text-xl font-bold">What we learned about your thinking</h2>
              <Source of="ai" />
              <ul className="divide-y divide-rule">
                {believed.map((a) => (
                  <li key={a.question.id} className="py-2">
                    <p className="text-sm">
                      Line {a.belief!.line} · <span className="font-bold">{BELIEF_WORD[a.belief!.status]}</span>
                    </p>
                    <p className="break-words"><Prose>{beliefInContext(a)}</Prose></p>
                  </li>
                ))}
              </ul>
              <Source of="run" />
              <p className="text-sm">We ran each idea as code, and it gave exactly your answer.</p>
            </section>
          )}

          <section aria-label="Summary" className="space-y-3">
            <h2 className="font-display text-xl font-bold">What this shows</h2>
            <div aria-live="polite" className="space-y-3">
              {written === undefined ? (
                <Waiting>Writing your summary…</Waiting>
              ) : (
                <>
                  {written && <Source of="ai" />}
                  <p className="break-words"><Prose>{report.understands}</Prose></p>
                  <p className="break-words"><Prose>{report.gap}</Prose></p>
                  <p className="break-words"><Prose>{report.practise}</Prose></p>
                </>
              )}
            </div>
            {attempts.some((a) => a.reasoning === null) && <p className="text-sm">{UNMARKED}</p>}
          </section>

          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={onRetry} className="button-main">Try again</button>
            <button type="button" onClick={onNewCode} className="button-plain">Use different code</button>
            <button type="button" onClick={copy} className="button-plain">Copy result</button>
          </div>
          <p aria-live="polite" className="text-sm">
            {copied === "yes" && "Result copied."}
            {copied === "failed" && "Your browser blocked copying. Select the text below and copy it yourself."}
          </p>
          {copied === "failed" && (
            <textarea readOnly aria-label="Result text" value={text} rows={8} className="w-full border border-ink/60 p-3 font-mono text-sm" />
          )}
          <p className="text-sm">{DISCLAIMER}</p>
        </div>
      </div>
    </main>
  );
}
