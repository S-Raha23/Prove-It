"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { coverage } from "@/lib/github";
import { toExample, type Prepared, type RepoMapData } from "@/lib/prepare";
import { componentLinks, hasImportGraph, type Outline } from "@/lib/repo";
import { Source } from "./Belief";
import { RepoMap } from "./RepoMap";
import { SavedNote } from "./RepoReview";
import { Waiting } from "./Waiting";

const SKIPPED: Record<string, string> = {
  secret: "that may hold secrets",
  "dependency or build output": "from dependencies or build output",
  generated: "generated or minified",
  "over 100 KB": "over 100 KB",
};

function contents({ lines, items }: Outline): string {
  const count = (kind: string, one: string, many: string) => {
    const n = items.filter((i) => i.kind === kind).length;
    return n ? `${n} ${n === 1 ? one : many}` : "";
  };
  return [`${lines} ${lines === 1 ? "line" : "lines"}`, count("class", "class", "classes"), count("function", "function", "functions")].filter(Boolean).join(", ");
}

function FileList({ files, outlines }: { files: string[]; outlines: Map<string, Outline> }) {
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {files.map((path) => (
        <li key={path} className="py-2">
          <p className="break-all font-mono text-sm">{path}</p>
          <p className="text-sm text-ink/75">{contents(outlines.get(path)!)}</p>
        </li>
      ))}
    </ul>
  );
}

type Props = { map: RepoMapData; /** Missing while the questions are being written. */ prepared?: Prepared; onStart: () => void; onNewRepo: () => void };

/** Development only: writes the file behind the "Saved example" button. */
function saveExample(map: RepoMapData, { questions }: Prepared) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(toExample(map, questions, new Date().toISOString().slice(0, 10)))], { type: "application/json" }));
  link.download = "example-repo.json";
  link.click();
  URL.revokeObjectURL(link.href);
}

export function MapScreen({ map, prepared, onStart, onNewRepo }: Props) {
  const { scan, summary, components } = map;
  const [selected, setSelected] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const detail = useRef<HTMLHeadingElement>(null);
  const links = useMemo(() => componentLinks(components, scan.outlines, scan.edges), [components, scan]);
  const outlines = useMemo(() => new Map(scan.outlines.map((o) => [o.path, o])), [scan]);

  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus();
  }, []);
  useEffect(() => detail.current?.focus(), [selected]);

  const open = components.find((c) => c.id === selected);
  const placed = new Set(components.flatMap((c) => c.files));
  const unplaced = scan.outlines.map((o) => o.path).filter((p) => !placed.has(p));
  const nameOf = (id: string) => components.find((c) => c.id === id)!.name;
  const untraced = [...new Set(scan.outlines.map((o) => o.language))].filter((l) => l !== "CSS" && !hasImportGraph(l));
  const traced = scan.outlines.some((o) => hasImportGraph(o.language));
  const skipped = Object.entries(scan.skipped);
  const uses = links.filter((l) => l.from === selected).sort((a, b) => b.imports - a.imports);
  const usedBy = links.filter((l) => l.to === selected).sort((a, b) => b.imports - a.imports);
  const linkText = (list: { id: string; imports: number }[]) =>
    list.map(({ id, imports }) => `${nameOf(id)} (${imports} ${imports === 1 ? "import" : "imports"})`).join(", ") || "none of the other parts";

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-10 pt-4 sm:pt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <p className="font-display text-lg font-bold text-pen">Prove It</p>
        <button type="button" onClick={onNewRepo} className="min-h-11 underline">Scan another repo</button>
      </div>
      <h1 ref={title} tabIndex={-1} className="break-words font-display text-3xl font-bold outline-none sm:text-5xl">{scan.name}</h1>
      <SavedNote map={map} />
      {summary ? (
        <div className="mt-3 space-y-2">
          <Source of="ai" />
          <p className="max-w-prose break-words text-lg">{summary}</p>
        </div>
      ) : (
        <p className="mt-3 max-w-prose">AI wasn&apos;t available this time, so the map groups files by folder.</p>
      )}

      <div className="mt-4 space-y-1 text-sm">
        <p className="text-base font-semibold">{coverage(scan)}</p>
        <p>
          Branch {scan.branch}. {scan.allFiles.toLocaleString("en")} files of every kind in the repo.
          {skipped.length > 0 && ` Left out on purpose: ${skipped.map(([why, n]) => `${n.toLocaleString("en")} ${SKIPPED[why] ?? why}`).join(", ")}.`}
        </p>
        {scan.truncated && (
          <p className="font-medium">This repo is so big that GitHub sent only part of its file list. The map covers that part only.</p>
        )}
        {scan.failed > 0 && (
          <p className="font-medium">GitHub didn&apos;t send {scan.failed} of the chosen files, so they aren&apos;t on the map. Scan again to retry.</p>
        )}
      </div>

      <div aria-live="polite" className="mt-5 space-y-2">
        {prepared?.questions.length === 0 ? (
          <p className="border-l-4 border-pen pl-3 font-medium">We couldn&apos;t make a question here that passes our checks, so there&apos;s no viva for this repo. Try another one.</p>
        ) : (
          <button type="button" onClick={onStart} disabled={!prepared} className="button-main">Start my viva</button>
        )}
        {!prepared && <Waiting>Writing your questions and checking them against the code. Have a look at the map.</Waiting>}
        {prepared && prepared.questions.length > 0 && (
          <p className="text-sm">
            {prepared.questions.length} {prepared.questions.length === 1 ? "question" : "questions"}, each checked against the real code.
            {!prepared.usedAi && " AI wasn't available, so they come only from the import graph and from running code."}
          </p>
        )}
        {process.env.NODE_ENV === "development" && prepared && !map.saved && (
          <button type="button" onClick={() => saveExample(map, prepared)} className="text-sm underline">Save as the example (development only)</button>
        )}
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[2fr_1fr] lg:gap-8">
        <div className="min-w-0">
          <RepoMap components={components} links={links} selected={selected} onSelect={(id) => setSelected(selected === id ? null : id)} />
          <p className="mt-3 text-sm">
            {links.length
              ? <>An arrow means “imports from”. <span className="hidden sm:inline">Two heads mean each part imports from the other. </span>Arrows come from the imports in the code, not from AI.</>
              : traced && "None of the files we read import across these parts, so there are no arrows."}
            {untraced.length > 0 && ` We can't trace imports in ${untraced.join(", ")}, so arrows are missing there.`}
          </p>
        </div>

        <div className="min-w-0">
          {open ? (
            <section aria-labelledby="part" className="space-y-3 border-2 border-ink p-4">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id="part" key={open.id} ref={detail} tabIndex={-1} className="min-w-0 scroll-mt-4 break-words font-display text-xl font-bold outline-none">
                  {open.name}
                </h2>
                <button type="button" onClick={() => setSelected(null)} className="min-h-11 px-2 underline">Close</button>
              </div>
              <p className="break-words">{open.purpose}</p>
              {traced && (
                <div className="space-y-1 text-sm">
                  <p className="break-words"><span className="font-semibold">Imports from:</span> {linkText(uses.map((l) => ({ id: l.to, imports: l.imports })))}</p>
                  <p className="break-words"><span className="font-semibold">Imported by:</span> {linkText(usedBy.map((l) => ({ id: l.from, imports: l.imports })))}</p>
                </div>
              )}
              <h3 className="font-semibold">{open.files.length} {open.files.length === 1 ? "file" : "files"}</h3>
              <FileList files={open.files} outlines={outlines} />
            </section>
          ) : (
            <section aria-label="The parts" className="space-y-3">
              <h2 className="font-display text-xl font-bold">The parts</h2>
              {summary && <Source of="ai" />}
              <dl className="space-y-3">
                {components.map((c) => (
                  <div key={c.id}>
                    <dt className="break-words font-semibold">{c.name}</dt>
                    <dd className="break-words">{c.purpose}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-sm">Choose a part on the map to see its files.</p>
            </section>
          )}
          {unplaced.length > 0 && (
            <details className="mt-6 border border-rule">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                {unplaced.length} {unplaced.length === 1 ? "file" : "files"} we read but AI didn&apos;t place
              </summary>
              <div className="px-3 pb-3"><FileList files={unplaced} outlines={outlines} /></div>
            </details>
          )}
        </div>
      </div>
    </main>
  );
}
