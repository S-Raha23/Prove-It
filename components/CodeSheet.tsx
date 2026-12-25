"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { LineStatus } from "@/lib/engine";
import { STATUS_WORD, diffLine } from "@/lib/viva";

export const ICON: Record<LineStatus, string> = {
  proven: "M2 6.5 5 9.5 10 3",
  shaky: "M1.5 7c1.5-3 3-3 4.5-1s3 2 4.5-1",
  gap: "M2.5 2.5l7 7M9.5 2.5l-7 7",
  untested: "M2.5 6h7",
};

export function StatusTag({ status }: { status: LineStatus }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-sans text-xs font-medium">
      <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d={ICON[status]} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{STATUS_WORD[status]}</span>
    </span>
  );
}

export type Change = { id: number; line: number; before: string; after: string };

export function PenChange({ change, plain }: { change: Change; plain: boolean }) {
  const { head, removed, added, tail } = diffLine(change.before, change.after);
  return (
    <span key={change.id}>
      {head}
      {removed && (
        <del className={removed.trim().length <= 2 ? "pen-slash" : `pen-strike ${plain ? "" : "text-pen"}`}>
          <span className="sr-only">removed: </span>
          {removed}
        </del>
      )}
      {added && (
        <ins className={`pen-write ${/\w/.test(added) ? "" : "pen-write-symbol"} ${plain ? "pen-write-plain" : "text-pen"}`}>
          <span className="sr-only"> added: </span>
          {added}
        </ins>
      )}
      <span className="sr-only"> end of change </span>
      {tail}
    </span>
  );
}

type Props = {
  source: string;
  /** The number of the first line shown, for part of a file. */
  first?: number;
  label?: string;
  /** Scrolled into view at first, but not marked. */
  startAt?: number;
  /** Lines the answer rests on, outlined once it is known. */
  marked?: { start: number; end: number };
  /** Lines closed at first, such as a long docstring. */
  fold?: { start: number; end: number } | null;
  change?: Change;
  heat?: Record<string, { status: LineStatus }>;
  /** The line that has just been marked, animated once. */
  sweep?: { line: number; id: number };
  selected?: number | null;
  onSelect?: (line: number) => void;
  className?: string;
};

export function CodeSheet({ source, first = 1, label = "Your code", startAt, marked, fold, change, heat = {}, sweep, selected, onSelect, className = "" }: Props) {
  const sheet = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(false);
  // Never hides a line the answer rests on.
  const folded = fold && !opened && !(marked && marked.start <= fold.end && marked.end >= fold.start) ? fold : null;
  const changedLine = change?.line;
  const changeId = change?.id;

  // Bring the changed line into view inside the sheet without scrolling the page.
  useEffect(() => {
    const box = sheet.current;
    const row = box?.querySelector<HTMLElement>("[data-current]");
    if (box && row) box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2;
  }, [changedLine, changeId, marked?.start]);

  return (
    <div
      ref={sheet}
      role="region"
      aria-label={label}
      tabIndex={0}
      className={`relative overflow-y-auto border border-rule bg-paper font-mono text-[13px] leading-7 sm:text-sm sm:leading-8 ${className}`}
    >
      <ol>
        {source.replace(/\n+$/, "").split("\n").map((raw, i) => {
          const n = i + first;
          if (folded && n === folded.start)
            return (
              <li key="fold" className="flex border-b border-rule">
                <span aria-hidden="true" className="w-9 shrink-0 border-r border-pen/50" />
                <button type="button" onClick={() => setOpened(true)} className="min-h-8 flex-1 px-3 text-left font-sans text-sm underline">
                  Show {folded.end - folded.start + 1} lines of documentation
                </button>
              </li>
            );
          if (folded && n > folded.start && n <= folded.end) return null;
          const text = raw.replace(/\t/g, "    ").trimEnd();
          const indent = text.length - text.trimStart().length;
          const status = heat[n]?.status;
          const isCurrent = changedLine === n;
          const isMarked = marked && n >= marked.start && n <= marked.end;
          const swept = sweep?.line === n;
          const body = (
            <>
              {status && (
                <span
                  key={swept ? `sweep-${sweep.id}` : "still"}
                  aria-hidden="true"
                  className={`absolute inset-y-0.5 left-0 right-0 bg-${status} ${swept ? "highlight-sweep" : ""}`}
                />
              )}
              <span
                className="relative min-w-0 flex-1 break-words"
                style={{ paddingLeft: `${indent + 2}ch`, textIndent: "-2ch" } as CSSProperties}
              >
                {change && isCurrent ? <PenChange key={change.id} change={change} plain={Boolean(status)} /> : text.trimStart() || "\u00a0"}
              </span>
              {status && (
                <span className="relative">
                  <StatusTag status={status} />
                </span>
              )}
            </>
          );
          const row = "relative flex w-full min-w-0 flex-1 items-baseline gap-2 pl-3 pr-2 text-left";
          return (
            <li key={n} data-current={isCurrent || n === (marked?.start ?? startAt) || undefined} className={`flex border-b border-rule last:border-b-0 ${isMarked ? "bg-rule font-bold" : ""}`}>
              <span
                className={`w-9 shrink-0 select-none border-r border-pen/50 pr-2 text-right ${
                  isCurrent ? "font-bold text-pen" : "text-ink/65"
                }`}
              >
                <span className="sr-only">Line </span>
                {n}
              </span>
              {onSelect && status && status !== "untested" ? (
                <button
                  type="button"
                  aria-expanded={selected === n}
                  onClick={() => onSelect(n)}
                  className={`${row} cursor-pointer hover:underline ${selected === n ? "font-bold" : ""}`}
                >
                  {body}
                </button>
              ) : (
                <div className={row}>{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
