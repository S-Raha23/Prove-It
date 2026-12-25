"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { RepoMapData } from "@/lib/prepare";
import { TYPE_NAME, componentStatus, fallbackRepoReport, rereadFirst, type RepoAnswer, type RepoReport } from "@/lib/questions";
import { componentLinks } from "@/lib/repo";
import { DISCLAIMER } from "@/lib/viva";
import { RunLabel, Source } from "./Belief";
import { RepoMap } from "./RepoMap";
import { AnswerReview, CodePicture, GitHubLink, Prose, SavedNote } from "./RepoReview";
import { Waiting } from "./Waiting";

type Props = {
  map: RepoMapData;
  answers: RepoAnswer[];
  /** undefined while AI is writing it, null if it could not. */
  report?: RepoReport | null;
  onRetry: () => void;
  onNewRepo: () => void;
};

export function RepoResult({ map, answers, report: written, onRetry, onNewRepo }: Props) {
  const { scan, components } = map;
  const [selected, setSelected] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const detail = useRef<HTMLHeadingElement>(null);
  const links = useMemo(() => componentLinks(components, scan.outlines, scan.edges), [components, scan]);
  const status = useMemo(() => componentStatus(components, answers), [components, answers]);
  const tested = components.filter((c) => status[c.id] !== "untested").length;
  const report = written ?? fallbackRepoReport(components, answers);
  const reread = rereadFirst(answers);
  const open = components.find((c) => c.id === selected);
  const about = answers.filter((a) => a.question.component === selected);

  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus();
  }, []);
  useEffect(() => detail.current?.focus(), [selected]);

  return (
    <RunLabel value="Verified by running it">
      <main className="mx-auto w-full max-w-6xl px-4 pb-10 pt-4 sm:pt-8">
        <p className="font-display text-lg font-bold text-pen">Prove It</p>
        <h1 ref={title} tabIndex={-1} className="break-words font-display text-3xl font-bold outline-none sm:text-5xl">
          What you understand in {scan.name}
        </h1>
        <SavedNote map={map} />
        <p className="mt-2 text-lg">
          {tested} of {components.length} components tested · {scan.outlines.length.toLocaleString("en")} of {scan.truncated ? "at least " : ""}
          {scan.codeFiles.toLocaleString("en")} code files read
        </p>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[3fr_2fr] lg:gap-8">
          <div className="min-w-0">
            <RepoMap components={components} links={links} status={status} selected={selected} onSelect={(id) => setSelected(selected === id ? null : id)} />
            <p className="mt-3 text-sm">Choose a component to see its question, your answer and the code. An arrow means “imports from”.</p>
          </div>

          <div className="min-w-0 space-y-6">
            {open && (
              <section aria-labelledby="part" className="space-y-5 border-2 border-ink p-4">
                <div className="flex items-baseline justify-between gap-4">
                  <h2 id="part" key={open.id} ref={detail} tabIndex={-1} className="min-w-0 scroll-mt-4 break-words font-display text-xl font-bold outline-none">
                    {open.name}
                  </h2>
                  <button type="button" onClick={() => { setSelected(null); title.current?.focus(); }} className="min-h-11 px-2 underline">Close</button>
                </div>
                <p className="break-words">{open.purpose}</p>
                {!about.length && <p>No question was about this component, so nothing is known about it yet.</p>}
                {about.map((a) => (
                  <div key={a.question.id} className="space-y-4 border-t border-rule pt-4">
                    <p className="text-sm font-bold">{TYPE_NAME[a.question.type]}</p>
                    <p className="break-words font-semibold"><Prose>{a.question.question}</Prose></p>
                    <AnswerReview map={map} answer={a} showAnswer />
                    {(a.question.type === "why" || a.question.type === "change" || a.question.type === "run") && (
                      <CodePicture question={a.question} answered className="max-h-96" />
                    )}
                    {a.question.type === "breaks" && (
                      <pre tabIndex={0} aria-label="The import lines" className="overflow-x-auto border border-rule p-3 font-mono text-xs">
                        {a.question.evidence.map((e) => `${e.file}:${e.start}\n${e.quote}`).join("\n\n")}
                      </pre>
                    )}
                  </div>
                ))}
              </section>
            )}

            <section aria-label="Summary" className="space-y-4">
              <div aria-live="polite" className="space-y-4">
                {written === undefined ? (
                  <Waiting>Writing your summary…</Waiting>
                ) : (
                  <>
                    {written && <Source of="ai" />}
                    <div>
                      <h2 className="font-display text-xl font-bold">What you understand</h2>
                      <p className="break-words"><Prose>{report.understands}</Prose></p>
                    </div>
                    <div>
                      <h2 className="font-display text-xl font-bold">What you seem to misunderstand</h2>
                      <p className="break-words"><Prose>{report.misunderstands}</Prose></p>
                    </div>
                  </>
                )}
              </div>
              <div>
                <h2 className="font-display text-xl font-bold">Reread this first</h2>
                {reread ? <GitHubLink map={map} at={reread} /> : <p>Nothing stood out. Pick a component marked “Not tested”.</p>}
              </div>
              {answers.some((a) => a.mark === null && a.question.type !== "run") && <p className="text-sm">AI couldn&apos;t mark every answer this time. Those don&apos;t count towards the map.</p>}
            </section>

            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={onRetry} className="button-main">Try again</button>
              <button type="button" onClick={onNewRepo} className="button-plain">Scan another repo</button>
            </div>
            <p className="text-sm">{DISCLAIMER}</p>
          </div>
        </div>
      </main>
    </RunLabel>
  );
}
