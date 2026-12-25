"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { coverage } from "@/lib/github";
import { toExample, type Prepared, type RepoMapData } from "@/lib/prepare";
import { hasImportGraph, type Outline } from "@/lib/repo";
import { Source } from "./Belief";
import { RepoMap } from "./RepoMap";
import { SavedNote } from "./RepoReview";
import { FileTrace, MapKey, Path } from "./RepoTrace";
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

function FileList({ files, outlines, onSelect }: { files: string[]; outlines: Map<string, Outline>; onSelect: (path: string) => void }) {
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {files.map((path) => (
        <li key={path} className="py-2">
          <button type="button" onClick={() => onSelect(path)} className="text-left font-mono text-[13px] underline [overflow-wrap:anywhere]"><Path>{path}</Path></button>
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
  const outlines = useMemo(() => new Map(scan.outlines.map((o) => [o.path, o])), [scan]);

  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus();
  }, []);
  useEffect(() => detail.current?.focus(), [selected]);

  const open = components.find((c) => c.id === selected);
  const placed = new Set(components.flatMap((c) => c.files));
  const unplaced = scan.outlines.map((o) => o.path).filter((p) => !placed.has(p));
  const untraced = [...new Set(scan.outlines.map((o) => o.language))].filter((l) => l !== "CSS" && !hasImportGraph(l));
  const skipped = Object.entries(scan.skipped);
  const toggle = (id: string) => setSelected((now) => (now === id ? null : id));

  return (
    <main className="mx-auto w-full max-w-[100rem] px-4 pb-10 pt-4 sm:pt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <p className="font-display text-lg font-bold text-pen">Prove It</p>
        <button type="button" onClick={onNewRepo} className="min-h-11 underline">Scan another repo</button>
      </div>
      <h1 ref={title} tabIndex={-1} className="break-words font-display text-3xl font-bold outline-none sm:text-4xl">{scan.name}</h1>
      <SavedNote map={map} />
      {summary ? (
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <Source of="ai" />
          <p className="min-w-0 break-words text-lg">{summary}</p>
        </div>
      ) : (
        <p className="mt-3 max-w-prose">AI wasn&apos;t available this time, so the map groups files by folder.</p>
      )}

      <div className="mt-3 space-y-1 text-sm">
        <p className="font-semibold">{coverage(scan)}</p>
        {scan.truncated && (
          <p className="font-medium">This repo is so big that GitHub sent only part of its file list. The map covers that part only.</p>
        )}
        {scan.failed > 0 && (
          <p className="font-medium">GitHub didn&apos;t send {scan.failed} of the chosen files, so they aren&apos;t on the map. Scan again to retry.</p>
        )}
        <details>
          <summary className="w-fit cursor-pointer">About this scan</summary>
          <p>
            Branch {scan.branch}, commit <span className="font-mono">{scan.commit.slice(0, 7)}</span>. {scan.allFiles.toLocaleString("en")} files of every kind in the repo.
            {skipped.length > 0 && ` Left out on purpose: ${skipped.map(([why, n]) => `${n.toLocaleString("en")} ${SKIPPED[why] ?? why}`).join(", ")}.`}
          </p>
        </details>
      </div>

      <div aria-live="polite" className="mt-4 space-y-2">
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

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-8">
        <div className="min-w-0">
          <RepoMap map={map} selected={selected} onSelect={toggle} />
          <MapKey map={map} />
          {untraced.length > 0 && <p className="mt-1 text-sm">We can&apos;t trace imports in {untraced.join(", ")}, so arrows are missing there.</p>}
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
          {selected ? (
            <section aria-labelledby="part" className="space-y-3 border-2 border-ink p-4">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id="part" key={selected} ref={detail} tabIndex={-1} className={`min-w-0 scroll-mt-4 font-bold outline-none ${open ? "break-words font-display text-xl" : "font-mono text-base [overflow-wrap:anywhere]"}`}>
                  {open ? open.name : <Path>{selected}</Path>}
                </h2>
                <button type="button" onClick={() => setSelected(null)} className="min-h-11 px-2 underline">Close</button>
              </div>
              {open ? (
                <>
                  <p className="break-words">{open.purpose}</p>
                  <h3 className="font-semibold">{open.files.length} {open.files.length === 1 ? "file" : "files"}</h3>
                  <FileList files={open.files} outlines={outlines} onSelect={setSelected} />
                </>
              ) : (
                <FileTrace map={map} path={selected} onSelect={setSelected} />
              )}
            </section>
          ) : (
            <section aria-label="The parts" className="space-y-5">
              {scan.entries.length > 0 && (
                <div>
                  <h2 className="font-display text-xl font-bold">Where it starts</h2>
                  <ul className="mt-1 divide-y divide-rule border-y border-rule">
                    {scan.entries.map((e) => (
                      <li key={e.file} className="py-1.5">
                        <button type="button" onClick={() => setSelected(scan.outlines[e.file].path)} className="text-left font-mono text-[13px] underline [overflow-wrap:anywhere]"><Path>{scan.outlines[e.file].path}</Path></button>
                        <p className="text-sm text-ink/75">{e.why}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="space-y-3">
                <h2 className="font-display text-xl font-bold">The parts</h2>
                {summary && <Source of="ai" />}
                <dl className="space-y-3">
                  {components.map((c) => (
                    <div key={c.id}>
                      <dt className="break-words font-semibold">{c.name}</dt>
                      <dd className="break-words text-sm">{c.purpose}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>
          )}
          {unplaced.length > 0 && (
            <details className="mt-6 border border-rule">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                {unplaced.length} {unplaced.length === 1 ? "file" : "files"} we read but AI didn&apos;t place
              </summary>
              <div className="px-3 pb-3"><FileList files={unplaced} outlines={outlines} onSelect={setSelected} /></div>
            </details>
          )}
        </div>
      </div>
    </main>
  );
}
