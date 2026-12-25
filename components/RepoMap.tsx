"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { LineStatus } from "@/lib/engine";
import type { Component, Link } from "@/lib/repo";
import { STATUS_WORD } from "@/lib/viva";
import { ICON } from "./CodeSheet";

const NARROW = 560;
const PHONE = 460; // in a question, where the map shares the screen
const BOX_W = 184;
const BOX_H = 84;
const GAP_X = 28;
const GAP_Y = 76;
const PAD = 26;

type Box = { id: string; x: number; y: number; w: number; row: number };
type Layout = { boxes: Map<string, Box>; paths: { link: Link; both?: boolean; d: string }[]; height: number; boxH: number };

/** Users above what they use: order by outgoing minus incoming imports, then rank by the longest chain. */
function rankComponents(components: Component[], links: Link[]) {
  const left = new Set(components.map((c) => c.id));
  const order: string[] = [];
  while (left.size) {
    let best = "";
    let bestScore = -Infinity;
    for (const id of left) {
      let score = 0;
      for (const l of links) if (left.has(l.from) && left.has(l.to)) score += l.from === id ? l.imports : l.to === id ? -l.imports : 0;
      if (score > bestScore) [best, bestScore] = [id, score];
    }
    left.delete(best);
    order.push(best);
  }
  const at = new Map(order.map((id, i) => [id, i]));
  const rank = new Map<string, number>();
  for (const id of order)
    rank.set(id, Math.max(0, ...links.filter((l) => l.to === id && at.get(l.from)! < at.get(id)!).map((l) => rank.get(l.from)! + 1)));
  const linked = new Set(links.flatMap((l) => [l.from, l.to]));
  const last = Math.max(0, ...rank.values());
  for (const id of order) if (!linked.has(id) && linked.size) rank.set(id, last + 1);
  return { order, rank };
}

function wideLayout(components: Component[], all: Link[], width: number): Layout {
  const { order, rank } = rankComponents(components, all);
  // Two parts that import each other share one line with two heads.
  const back = (l: Link) => all.find((o) => o.from === l.to && o.to === l.from);
  const links = all.filter((l) => {
    const other = back(l);
    return !other || l.imports > other.imports || (l.imports === other.imports && l.from < l.to);
  });
  const perRow = Math.max(2, Math.floor((width - 2 * PAD + GAP_X) / (BOX_W + GAP_X)));
  const rows: string[][] = [];
  for (let r = 0; r <= Math.max(...rank.values()); r++) {
    const row = order.filter((id) => rank.get(id) === r);
    for (let i = 0; i < row.length; i += perRow) rows.push(row.slice(i, i + perRow));
  }
  const boxes = new Map<string, Box>();
  const center = (id: string) => boxes.get(id)!.x + BOX_W / 2;
  rows.forEach((row, r) => {
    // Put each box roughly under the ones that point to it.
    const pull = (id: string) => {
      const above = links.filter((l) => l.to === id && boxes.has(l.from)).map((l) => center(l.from));
      return above.length ? above.reduce((a, b) => a + b, 0) / above.length : width / 2;
    };
    const sorted = [...row].sort((a, b) => pull(a) - pull(b));
    const start = (width - (row.length * BOX_W + (row.length - 1) * GAP_X)) / 2;
    sorted.forEach((id, i) => boxes.set(id, { id, x: start + i * (BOX_W + GAP_X), y: 8 + r * (BOX_H + GAP_Y), w: BOX_W, row: r }));
    rows[r] = sorted;
  });

  // Spread arrow ends along each side of a box, ordered by where they lead.
  const ends = new Map<string, { link: Link; other: number }[]>();
  const side = (l: Link, end: "from" | "to") => {
    const [a, b] = [boxes.get(l.from)!.row, boxes.get(l.to)!.row];
    const bottom = a === b || (end === "from" ? b > a : a > b);
    return `${l[end]}:${bottom ? "bottom" : "top"}`;
  };
  for (const link of links)
    for (const end of ["from", "to"] as const) {
      const key = side(link, end);
      ends.set(key, [...(ends.get(key) ?? []), { link, other: center(link[end === "from" ? "to" : "from"]) }]);
    }
  for (const list of ends.values()) list.sort((a, b) => a.other - b.other);
  const port = (l: Link, end: "from" | "to") => {
    const key = side(l, end);
    const list = ends.get(key)!;
    const step = Math.min(20, (BOX_W - 32) / list.length);
    const box = boxes.get(l[end])!;
    return { x: center(l[end]) + (list.findIndex((e) => e.link === l) - (list.length - 1) / 2) * step, y: key.endsWith("bottom") ? box.y + BOX_H : box.y };
  };

  const used = new Map<string, number>();
  const paths = links.map((link) => {
    const a = boxes.get(link.from)!;
    const b = boxes.get(link.to)!;
    const from = port(link, "from");
    const to = port(link, "to");
    if (a.row === b.row) return { link, both: !!back(link), d: `M${from.x} ${from.y}C${from.x} ${from.y + 48} ${to.x} ${to.y + 48} ${to.x} ${to.y}` };
    // Pass rows in between through the gaps, never behind a box.
    const dir = b.row > a.row ? 1 : -1;
    const points = [from];
    for (let r = a.row + dir; r !== b.row; r += dir) {
      const row = rows[r].map((id) => boxes.get(id)!);
      const gaps = [row[0].x - GAP_X / 2, ...row.map((box) => box.x + BOX_W + GAP_X / 2)];
      const aim = from.x + ((to.x - from.x) * (r - a.row)) / (b.row - a.row);
      const gap = gaps.reduce((best, g) => (Math.abs(g - aim) < Math.abs(best - aim) ? g : best));
      const key = `${r}:${gap}`;
      const n = used.get(key) ?? 0;
      used.set(key, n + 1);
      const x = gap + (n % 2 ? 1 : -1) * Math.min(10, Math.ceil(n / 2) * 5);
      const top = { x, y: row[0].y - 6 };
      const bottom = { x, y: row[0].y + BOX_H + 6 };
      points.push(...(dir > 0 ? [top, bottom] : [bottom, top]));
    }
    points.push(to);
    let d = `M${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      const [p, q] = [points[i - 1], points[i]];
      const mid = (p.y + q.y) / 2;
      d += `C${p.x} ${mid} ${q.x} ${mid} ${q.x} ${q.y}`;
    }
    return { link, both: !!back(link), d };
  });
  return { boxes, paths, height: 8 + rows.length * (BOX_H + GAP_Y) - GAP_Y + 52, boxH: BOX_H };
}

/** One column, with one lane beside it for each component that imports others. */
function narrowLayout(components: Component[], links: Link[], width: number): Layout {
  const { order, rank } = rankComponents(components, links);
  const column = [...order].sort((a, b) => rank.get(a)! - rank.get(b)!);
  const sources = column.filter((id) => links.some((l) => l.from === id));
  const lanes = sources.length * 9 + (sources.length ? 16 : 0);
  const w = width - lanes - 2;
  const boxes = new Map(column.map((id, i) => [id, { id, x: 1, y: 4 + i * (BOX_H + 18), w, row: i }]));
  const paths = links.map((link) => {
    const lane = sources.indexOf(link.from);
    const x = 1 + w + 14 + lane * 9;
    const incoming = links.filter((l) => l.to === link.to).sort((a, b) => sources.indexOf(a.from) - sources.indexOf(b.from));
    const startY = boxes.get(link.from)!.y + 14;
    const endY = boxes.get(link.to)!.y + 28 + (incoming.indexOf(link) + 0.5) * Math.min(12, (BOX_H - 34) / incoming.length);
    return { link, d: `M${1 + w} ${startY}H${x}V${endY}H${1 + w}` };
  });
  return { boxes, paths, height: column.length * (BOX_H + 18) + 4, boxH: BOX_H };
}

/** Names only, for a question on a phone, where the question must stay on screen. */
function compactLayout(components: Component[], width: number): Layout {
  const boxes = new Map(components.map((c, i) => [c.id, { id: c.id, x: 1, y: 2 + i * 40, w: width - 2, row: i }]));
  return { boxes, paths: [], height: components.length * 40 + 2, boxH: 34 };
}

function wrap(text: string, max: number): string[] {
  const lines: string[] = [""];
  for (const word of text.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (!last || last.length + word.length + 1 <= max) lines[lines.length - 1] = last ? `${last} ${word}` : word;
    else lines.push(word);
  }
  const short = lines.length > 2 ? [lines[0], `${lines[1]}…`] : lines;
  return short.map((l) => (l.length > max ? `${l.slice(0, max - 1)}…` : l));
}

type Props = {
  components: Component[];
  links: Link[];
  selected?: string | null;
  /** Without it the map is a picture, not a control. */
  onSelect?: (id: string) => void;
  /** Marks each part after a viva. */
  status?: Record<string, LineStatus>;
  /** Parts a question is about. */
  highlight?: string[];
  compactOnPhone?: boolean;
};

export function RepoMap({ components, links, selected = null, onSelect, status, highlight, compactOnPhone = false }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    if (holder.current) observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(
    () => {
      if (!width) return null;
      if (width >= (compactOnPhone ? PHONE : NARROW)) return wideLayout(components, links, width);
      return compactOnPhone ? compactLayout(components, width) : narrowLayout(components, links, width);
    },
    [components, links, width, compactOnPhone],
  );
  const touches = (l: Link) => l.from === selected || l.to === selected;

  return (
    <div ref={holder} className={`w-full ${compactOnPhone ? "" : "min-h-64"}`}>
      {layout && (
        <svg width={width} height={layout.height} role={onSelect ? "group" : "img"} aria-label={`Map of the repo's parts${highlight?.length ? `. This question is about: ${components.filter((c) => highlight.includes(c.id)).map((c) => c.name).join(", ")}` : ""}`} className="block font-sans">
          <defs>
            {["ink", "pen"].map((color) => (
              <marker key={color} id={`arrow-${color}`} viewBox="0 0 8 8" refX="7.5" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                <path d="M0 0.5 8 4 0 7.5Z" className={color === "pen" ? "fill-pen" : "fill-ink"} />
              </marker>
            ))}
          </defs>
          <g aria-hidden="true" fill="none">
            {[...layout.paths]
              .sort((a, b) => Number(touches(a.link)) - Number(touches(b.link)))
              .map(({ link, both, d }) => {
                const on = touches(link);
                return (
                  <path
                    key={`${link.from}-${link.to}`}
                    data-link={`${link.from}>${link.to}`}
                    d={d}
                    strokeWidth={on ? 2.25 : 1.5}
                    strokeLinejoin="round"
                    className={on ? "stroke-pen" : "stroke-ink"}
                    opacity={selected && !on ? 0.2 : on ? 1 : 0.65}
                    markerStart={both ? `url(#arrow-${on ? "pen" : "ink"})` : undefined}
                    markerEnd={`url(#arrow-${on ? "pen" : "ink"})`}
                  />
                );
              })}
          </g>
          {components.map((c) => {
            const box = layout.boxes.get(c.id)!;
            const isOn = selected === c.id;
            const isLit = highlight?.includes(c.id) ?? false;
            const small = layout.boxH < BOX_H;
            const lines = wrap(c.name, Math.floor((box.w - 28) / 8.4)).slice(0, small ? 1 : 2);
            const mark = status?.[c.id];
            const files = `${c.files.length} ${c.files.length === 1 ? "file" : "files"}`;
            return (
              <g
                key={c.id}
                {...(onSelect && {
                  role: "button",
                  tabIndex: 0,
                  "aria-pressed": isOn,
                  "aria-label": `${c.name}, ${mark ? STATUS_WORD[mark] : files}`,
                  onClick: () => onSelect(c.id),
                  onKeyDown: (e: KeyboardEvent) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    onSelect(c.id);
                  },
                })}
                transform={`translate(${box.x} ${box.y})`}
                data-lit={isLit || undefined}
                className={onSelect ? "group cursor-pointer" : ""}
              >
                <rect
                  width={box.w}
                  height={layout.boxH}
                  rx="3"
                  strokeWidth={isOn || isLit ? 3 : 1.5}
                  className={`${mark ? `fill-${mark}` : isOn || isLit ? "fill-rule" : "fill-paper group-hover:fill-rule"} ${isLit ? "stroke-pen" : "stroke-ink"}`}
                />
                <text x="14" y={small ? 22 : lines.length > 1 ? 26 : 34} className="fill-ink text-[15px] font-bold">
                  {lines.map((l, i) => <tspan key={i} x="14" dy={i ? 19 : 0}>{l}</tspan>)}
                </text>
                {mark && (
                  <path d={ICON[mark]} transform={`translate(14 ${BOX_H - 24})`} fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="stroke-ink" />
                )}
                {!small && (
                  <text x={mark ? 31 : 14} y={BOX_H - 14} className="fill-ink text-[13px]">{mark ? STATUS_WORD[mark] : files}</text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
