"use client";

import type { ReactNode } from "react";
import type { LineStatus } from "@/lib/engine";
import { headingsIn, pageLink, type Heading, type WebPage } from "@/lib/page";
import type { PageMapData } from "@/lib/prepare";
import { StatusTag } from "./CodeSheet";

const MAX_ROWS = 6;
const NEAR = 2; // sections shown on each side of the one asked about

export function HeadingLink({ page, id, children }: { page: WebPage; id: string; children: ReactNode }) {
  return <a href={pageLink(page, id)} target="_blank" rel="noreferrer" className="text-sm underline [overflow-wrap:anywhere]">{children}</a>;
}

export const wordCount = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "word" : "words"}`;
const number = (h: Heading) => (h.id === "0" ? "" : h.id);

type Props = {
  map: PageMapData;
  /** A heading's id. */
  selected?: string | null;
  /** Without it the map is a picture, not a control. */
  onSelect?: (id: string) => void;
  status?: { parts: Record<string, LineStatus>; files: Record<string, LineStatus> };
  /** The section a question is about. */
  highlight?: string;
  /** One column, with only the highlighted section's headings. */
  compact?: boolean;
};

/** The page's own headings, numbered and nested as they are on the page. */
export function PageMap({ map: { page, components }, selected = null, onSelect, status, highlight, compact = false }: Props) {
  const lit = components.findIndex((c) => c.id === highlight);
  const near = compact && lit >= 0 ? components.slice(Math.max(0, lit - NEAR), lit + NEAR + 1) : components;
  const others = components.length - near.length;
  const total = (h: Heading) => (h.level ? h.words : headingsIn(page, h.id).reduce((n, x) => n + x.words, 0));

  const row = (h: Heading, mark: LineStatus | undefined, className: string) => {
    const inside = (
      <>
        {number(h) && <span className={`${h.level ? "w-10" : "w-6"} shrink-0 font-mono text-xs leading-6`}>{number(h)}</span>}
        <span className="min-w-0 flex-1 break-words">{h.title}</span>
        {mark ? <StatusTag status={mark} /> : !compact && !status && total(h) > 0 && <span className="shrink-0 text-xs font-normal leading-6 text-ink/75">{wordCount(total(h))}</span>}
      </>
    );
    const look = `flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left ${mark ? `bg-${mark}` : ""} ${className}`;
    return onSelect ? (
      <button type="button" aria-pressed={selected === h.id} onClick={() => onSelect(h.id)} className={`${look} min-h-9 hover:underline ${selected === h.id ? "outline-2 -outline-offset-2 outline-pen" : ""}`}>
        {inside}
      </button>
    ) : (
      <div className={look}>{inside}</div>
    );
  };

  return (
    <>
    <ol aria-label="The page's sections" className={compact ? "space-y-2" : "gap-4 sm:columns-2 xl:columns-3"}>
      {near.map((c) => {
        const [head, ...subs] = headingsIn(page, c.id);
        const isLit = highlight === c.id;
        // A chosen or asked heading is always shown, even if it would be behind "+N more".
        const must = (h: Heading) => h.id === selected || Boolean(status?.files[h.id]);
        const top = subs.filter((h, i) => i < MAX_ROWS || must(h));
        const rows = compact && !isLit ? [] : top;
        const more = subs.length - rows.length;
        return (
          <li key={c.id} data-section={c.id} data-lit={isLit || undefined} className={`break-inside-avoid border ${compact ? "" : "mb-4"} ${isLit ? "border-2 border-pen" : "border-ink/50"} bg-rule/35`}>
            {row(head, status?.parts[c.id], "font-bold")}
            {rows.length > 0 && (
              <ol className="border-t border-ink/25 bg-paper py-1 text-sm">
                {rows.map((h) => (
                  <li key={h.id} style={{ paddingLeft: `${(Math.min(h.level, 3) - 1) * 16 + 10}px` }}>
                    <div className="border-l border-ink/40">{row(h, status?.files[h.id], "")}</div>
                  </li>
                ))}
              </ol>
            )}
            {more > 0 && !compact && (
              onSelect
                ? <button type="button" onClick={() => onSelect(c.id)} aria-label={`${more} more headings in ${c.name}`} className="min-h-9 px-2.5 text-xs hover:underline">+{more} more</button>
                : <p className="px-2.5 py-1.5 text-xs">+{more} more</p>
            )}
          </li>
        );
      })}
    </ol>
    {others > 0 && <p className="mt-2 text-sm">And {others} more {others === 1 ? "section" : "sections"} on the page.</p>}
    </>
  );
}
