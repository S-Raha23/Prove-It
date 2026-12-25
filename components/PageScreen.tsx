"use client";

import { useEffect, useRef, useState } from "react";
import { headingsIn, pageCoverage, sectionOf } from "@/lib/page";
import { EXAMPLE_PAGE, toExamplePage, type PageMapData, type Prepared } from "@/lib/prepare";
import { SavedNote } from "./RepoReview";
import { saveFile } from "./saveFile";
import { HeadingLink, PageMap, wordCount } from "./PageMap";
import { Waiting } from "./Waiting";
import { Logo } from "./Logo";

type Props = { map: PageMapData; /** Missing while the questions are being written. */ prepared?: Prepared; onStart: () => void; onNewPage: () => void };

/** The map screen for a web page. */
export function PageScreen({ map, prepared, onStart, onNewPage }: Props) {
  const { page, components } = map;
  const [selected, setSelected] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const detail = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus();
  }, []);
  useEffect(() => detail.current?.focus(), [selected]);

  const inside = selected === null ? [] : headingsIn(page, sectionOf(selected));
  const open = page.headings.find((h) => h.id === selected);
  // For a heading inside a section, only what is nested under it.
  const from = inside.findIndex((h) => h.id === selected);
  const end = inside.findIndex((h, i) => i > from && h.level <= (open?.level ?? 0));
  const shown = inside.slice(from, end < 0 ? undefined : end);

  return (
    <main className="mx-auto w-full max-w-[100rem] px-4 pb-10 pt-4 sm:pt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <Logo />
        <button type="button" onClick={onNewPage} className="min-h-11 underline">Read another page</button>
      </div>
      <h1 ref={title} tabIndex={-1} className="break-words font-display text-3xl font-bold outline-none sm:text-4xl">{page.title}</h1>
      <p className="mt-1"><a href={page.url} target="_blank" rel="noreferrer" className="text-sm underline [overflow-wrap:anywhere]">{page.url}</a></p>
      <SavedNote map={map} />
      <p className="mt-2 text-sm font-semibold">{pageCoverage(page)}</p>

      <div aria-live="polite" className="mt-4 space-y-2">
        {prepared?.questions.length === 0 ? (
          <p className="border-l-4 border-pen pl-3 font-medium">We couldn&apos;t make a question here that passes our checks, so there&apos;s no viva for this page. Try another one.</p>
        ) : (
          <button type="button" onClick={onStart} disabled={!prepared} className="button-main">Start my viva</button>
        )}
        {!prepared && <Waiting>Writing your questions and checking their quotes against the page. Have a look at its structure.</Waiting>}
        {prepared && prepared.questions.length > 0 && (
          <p className="text-sm">
            {prepared.questions.length} {prepared.questions.length === 1 ? "question" : "questions"}, each tied to a quote we found on the page.
            {!prepared.usedAi && " AI wasn't available, so they are general questions built from the headings."}
          </p>
        )}
        {process.env.NODE_ENV === "development" && prepared?.usedAi && !map.saved && page.url === EXAMPLE_PAGE.url && (
          <button type="button" onClick={() => saveFile("example-page.json", toExamplePage(map, prepared.questions, new Date().toISOString().slice(0, 10)))} className="text-sm underline">Save as the example (development only)</button>
        )}
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-8">
        <div className="min-w-0">
          <h2 className="mb-2 font-display text-xl font-bold">How the page is built</h2>
          <PageMap map={map} selected={selected} onSelect={(id) => setSelected((now) => (now === id ? null : id))} />
          <p className="text-sm">These are the page&apos;s own headings, read by plain code, not AI.</p>
          {page.left.length > 0 && (
            <details className="mt-1 text-sm">
              <summary className="w-fit cursor-pointer">Not drawn: {page.left.length} {page.left.length === 1 ? "section" : "sections"}, such as references or very short ones</summary>
              <p className="break-words">{page.left.join(", ")}</p>
            </details>
          )}
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
          {open ? (
            <section aria-labelledby="part" className="space-y-3 border-2 border-ink p-4">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id="part" key={selected} ref={detail} tabIndex={-1} className="min-w-0 scroll-mt-4 break-words font-display text-xl font-bold outline-none">{open.title}</h2>
                <button type="button" onClick={() => setSelected(null)} className="min-h-11 px-2 underline">Close</button>
              </div>
              <p className="text-sm">{wordCount(shown.reduce((n, h) => n + h.words, 0))}{shown.length > 1 ? ` under ${shown.length} headings` : ""}</p>
              <ul className="divide-y divide-rule border-y border-rule">
                {shown.map((h) => (
                  <li key={h.id} className="py-1.5"><HeadingLink page={page} id={h.id}>{h.title}</HeadingLink></li>
                ))}
              </ul>
              <p className="text-sm">These links open the page itself.</p>
            </section>
          ) : (
            <p className="text-sm">
              {components.length} {components.length === 1 ? "section" : "sections"}. Choose one to see its headings and open that part of the page.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
