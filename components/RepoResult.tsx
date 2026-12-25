"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { pageCoverage } from "@/lib/page";
import type { VivaMap } from "@/lib/prepare";
import { TYPE_NAME, componentStatus, fallbackRepoReport, fileStatus, filesOf, isAboutPage, rereadFirst, type RepoAnswer, type RepoReport } from "@/lib/questions";
import { DISCLAIMER, PAGE_DISCLAIMER } from "@/lib/viva";
import { RunLabel, Source } from "./Belief";
import { HeadingLink, PageMap } from "./PageMap";
import { RepoMap } from "./RepoMap";
import { AnswerReview, CodePicture, EvidenceLink, SavedNote } from "./RepoReview";
import { Prose } from "./Prose";
import { Path } from "./RepoTrace";
import { Waiting } from "./Waiting";

type Props = {
  map: VivaMap;
  answers: RepoAnswer[];
  /** undefined while AI is writing it, null if it could not. */
  report?: RepoReport | null;
  onRetry: () => void;
  onNewRepo: () => void;
};

export function RepoResult({ map, answers, report: written, onRetry, onNewRepo }: Props) {
  const { components } = map;
  const page = "page" in map ? map.page : null;
  const part = page ? "section" : "component";
  const [selected, setSelected] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const detail = useRef<HTMLHeadingElement>(null);
  const status = useMemo(() => componentStatus(components, answers), [components, answers]);
  const files = useMemo(() => fileStatus(answers), [answers]);
  const tested = components.filter((c) => status[c.id] !== "untested").length;
  const report = written ?? fallbackRepoReport(components, answers);
  const reread = rereadFirst(answers);
  const open = components.find((c) => c.id === selected);
  const about = answers.filter((a) => a.question.component === selected || filesOf(a.question).includes(selected ?? ""));

  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus();
  }, []);
  useEffect(() => detail.current?.focus(), [selected]);

  return (
    <RunLabel value="Verified by running it">
      <main className="mx-auto w-full max-w-[100rem] px-4 pb-10 pt-4 sm:pt-8">
        <p className="font-display text-lg font-bold text-pen">Prove It</p>
        <h1 ref={title} tabIndex={-1} className="break-words font-display text-3xl font-bold outline-none sm:text-5xl">
          What you understand in {"page" in map ? map.page.title : map.scan.name}
        </h1>
        <SavedNote map={map} />
        <p className="mt-2 text-lg">
          {tested} of {components.length} {part}{components.length === 1 ? "" : "s"} tested ·{" "}
          {"page" in map
            ? pageCoverage(map.page)
            : `${map.scan.outlines.length.toLocaleString("en")} of ${map.scan.truncated ? "at least " : ""}${map.scan.codeFiles.toLocaleString("en")} code files read`}
        </p>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-8">
          <div className="min-w-0">
            {"page" in map ? (
              <PageMap map={map} status={{ parts: status, files }} selected={selected} onSelect={(id) => setSelected(selected === id ? null : id)} />
            ) : (
              <RepoMap map={map} status={{ parts: status, files }} selected={selected} onSelect={(id) => setSelected(selected === id ? null : id)} />
            )}
            <p className="mt-3 text-sm">
              {page
                ? "Choose a section or a heading to see its questions and your answers. Coloured headings are the ones a question was about."
                : "Choose a file or a part to see its questions, your answers and the code. Coloured files are the ones a question was about. Arrows run from a file to one it imports."}
            </p>
          </div>

          <div className="min-w-0 space-y-6">
            {selected && (
              <section aria-labelledby="part" className="space-y-5 border-2 border-ink p-4">
                <div className="flex items-baseline justify-between gap-4">
                  <h2 id="part" key={selected} ref={detail} tabIndex={-1} className={`min-w-0 scroll-mt-4 font-bold outline-none ${open || page ? "break-words font-display text-xl" : "font-mono text-base [overflow-wrap:anywhere]"}`}>
                    {open ? open.name : page ? page.headings.find((h) => h.id === selected)?.title : <Path>{selected}</Path>}
                  </h2>
                  <button type="button" onClick={() => { setSelected(null); title.current?.focus(); }} className="min-h-11 px-2 underline">Close</button>
                </div>
                {open?.purpose && <p className="break-words">{open.purpose}</p>}
                {page && <p><HeadingLink page={page} id={selected}>Open it on the page</HeadingLink></p>}
                {!about.length && <p>No question was about this {open ? part : page ? "heading" : "file"}, so nothing is known about it yet.</p>}
                {about.map((a) => (
                  <div key={a.question.id} className="space-y-4 border-t border-rule pt-4">
                    <p className="text-sm font-bold">{TYPE_NAME[a.question.type]}</p>
                    <p className="break-words font-semibold"><Prose>{a.question.question}</Prose></p>
                    <AnswerReview map={map} answer={a} showAnswer />
                    {a.question.type !== "breaks" && !isAboutPage(a.question) && <CodePicture question={a.question} answered />}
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
                {reread ? <EvidenceLink map={map} at={reread} /> : <p>Nothing stood out. Pick a {part} marked “Not tested”.</p>}
              </div>
              {answers.some((a) => a.mark === null && a.question.type !== "run") && <p className="text-sm">AI couldn&apos;t mark every answer this time. Those don&apos;t count towards the map.</p>}
            </section>

            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={onRetry} className="button-main">Try again</button>
              <button type="button" onClick={onNewRepo} className="button-plain">{page ? "Read another page" : "Scan another repo"}</button>
            </div>
            <p className="text-sm">{page ? PAGE_DISCLAIMER : DISCLAIMER}</p>
          </div>
        </div>
      </main>
    </RunLabel>
  );
}
