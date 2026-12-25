"use client";

import { Fragment } from "react";
import { isTraced, leftOut, reach, unreadEdges } from "@/lib/flow";
import type { RepoMapData } from "@/lib/prepare";
import { githubLink } from "@/lib/questions";
import { hasImportGraph } from "@/lib/repo";

const MOST_LISTED = 14;

/** A path that breaks after its slashes, not inside a name. */
export function Path({ children }: { children: string }) {
  return children.split("/").map((part, i, all) => <Fragment key={i}>{part}{i < all.length - 1 && <>/<wbr /></>}</Fragment>);
}

function Files({ title, paths, none, onSelect }: { title: string; paths: string[]; none: string; onSelect: (path: string) => void }) {
  const row = (path: string) => (
    <li key={path}>
      <button type="button" onClick={() => onSelect(path)} className="min-h-8 text-left font-mono text-[13px] underline [overflow-wrap:anywhere]"><Path>{path}</Path></button>
    </li>
  );
  return (
    <div>
      <h3 className="text-sm font-semibold">{title} ({paths.length})</h3>
      {paths.length ? <ul>{paths.slice(0, MOST_LISTED).map(row)}</ul> : <p className="text-sm">{none}</p>}
      {paths.length > MOST_LISTED && (
        <details>
          <summary className="cursor-pointer text-sm">{paths.length - MOST_LISTED} more</summary>
          <ul>{paths.slice(MOST_LISTED).map(row)}</ul>
        </details>
      )}
    </div>
  );
}

/** Everything one file is connected to, from the import graph. */
export function FileTrace({ map, path, onSelect }: { map: RepoMapData; path: string; onSelect: (path: string) => void }) {
  const { scan, components } = map;
  const { outlines, unread } = scan;
  const paths = [...outlines.map((o) => o.path), ...unread.map((u) => u.path)];
  const id = paths.indexOf(path);
  const own = outlines[id];
  const { hidden } = leftOut(outlines);
  const all = [...scan.edges, ...unreadEdges(scan)];
  const main = all.filter((e) => !hidden.has(e.from) && !hidden.has(e.to));
  const uses = main.filter((e) => e.from === id).map((e) => paths[e.to]);
  const usedBy = main.filter((e) => e.to === id).map((e) => paths[e.from]);
  const side = all.filter((e) => e.to === id && hidden.has(e.from)).length;
  const back = reach(id, main, true).size;
  const ahead = reach(id, main).size;
  const entry = scan.entries.find((e) => e.file === id);
  const defines = own?.items.filter((i) => i.kind === "function" || i.kind === "class") ?? [];
  const link = (line: number) => githubLink(scan.name, scan.commit, { file: path, start: line, end: line });
  const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

  return (
    <div className="space-y-4">
      <p className="text-sm">
        {components.find((c) => c.files.includes(path))?.name ?? "Not placed in a part"}
        {own ? ` · ${own.lines} lines of ${own.language}` : ""}
        {entry ? ` · entry point: ${entry.why}` : ""}
      </p>
      {!own && (
        <p className="border-l-4 border-ink pl-3 text-sm">
          We didn&apos;t read this file ({unread[id - outlines.length].why === "over 100 KB" ? "it's over 100 KB" : "other files ranked higher"}), so we know what imports it, but not what it imports.
        </p>
      )}
      {own && !hasImportGraph(own.language) ? (
        <p className="text-sm">We can&apos;t trace imports in {own.language}.</p>
      ) : (
        <>
          <p className="text-sm">
            A change here can reach <strong>{files(back)}</strong> through imports.
            {own && <> It relies on <strong>{files(ahead)}</strong>, directly or not.</>}
          </p>
          {own && <Files title="Imports" paths={uses} none="No other file in this repo." onSelect={onSelect} />}
          <Files title="Imported by" paths={usedBy} none={entry ? "Nothing here. It's where things start." : "No file on the map."} onSelect={onSelect} />
          {side > 0 && <p className="text-sm">Also imported by {side} test or example {side === 1 ? "file" : "files"}.</p>}
        </>
      )}
      {defines.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">Defines ({defines.length})</h3>
          <ul className="max-h-72 overflow-y-auto" tabIndex={0} aria-label="Functions and classes">
            {defines.map((i) => (
              <li key={`${i.line}${i.name}`} className="flex gap-2 font-mono text-[13px] leading-6">
                <a href={link(i.line)} target="_blank" rel="noreferrer" className="w-10 shrink-0 text-right underline" aria-label={`Line ${i.line} on GitHub`}>{i.line}</a>
                <span className="min-w-0 break-all">{i.kind === "class" ? "class " : ""}{i.name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <a href={githubLink(scan.name, scan.commit, { file: path, start: 1, end: 1 })} target="_blank" rel="noreferrer" className="inline-block text-sm underline">Open on GitHub</a>
    </div>
  );
}

/** What the lines and boxes mean, and what was left out. */
export function MapKey({ map }: { map: RepoMapData }) {
  const { tests, others } = leftOut(map.scan.outlines);
  const hidden = [tests ? `${tests} test ${tests === 1 ? "file" : "files"}` : "", others ? `${others} example, docs or tooling ${others === 1 ? "file" : "files"}` : ""].filter(Boolean).join(" and ");
  return (
    <div className="mt-3 space-y-1 text-sm">
      {isTraced(map.scan.outlines) && (<>
      <p className="hidden sm:block">
        Arrows run from a file to a file it imports. To keep this readable, each file shows at most one incoming arrow. Choose a file to see all its links: red for what it imports, dashed for what imports it.
        A thicker edge means more files import it. Arrows come from the imports in the code, not from AI.
      </p>
      <p className="sm:hidden">Tap a file to mark what it imports and what imports it. This comes from the code, not from AI.</p>
      </>)}
      {hidden && <p>Not drawn: {hidden}.</p>}
    </div>
  );
}
