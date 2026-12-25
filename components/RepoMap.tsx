"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { LineStatus } from "@/lib/engine";
import { ENTRY_FRAME, NODE_H, UNREAD_FRAME, drawMap, leftOut, unreadEdges, type FileNode, type Line } from "@/lib/flow";
import type { RepoMapData } from "@/lib/prepare";
import { STATUS_WORD } from "@/lib/viva";
import { ICON } from "./CodeSheet";

type Props = {
  map: RepoMapData;
  /** A file's path or a component's id. */
  selected?: string | null;
  /** Without it the map is a picture, not a control. */
  onSelect?: (id: string) => void;
  /** After a viva: each component by id, and each file a question was about by path. */
  status?: { parts: Record<string, LineStatus>; files: Record<string, LineStatus> };
  /** Files a question is about. */
  highlight?: string[];
  /** False hides every arrow, when they would give an answer away. */
  arrows?: boolean;
  compact?: boolean;
};

export function RepoMap({ map, selected = null, onSelect, status, highlight, arrows = true, compact = false }: Props) {
  const { scan, components } = map;
  const holder = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    if (holder.current) observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);

  const asked = status ? Object.keys(status.files).join("\n") : "";
  const lit = highlight?.join("\n") ?? "";
  const drawing = useMemo(() => {
    if (!width) return null;
    // A chosen file is always drawn, even if it was behind "+N more".
    const must = [...asked.split("\n"), ...lit.split("\n"), selected ?? ""].filter(Boolean);
    return drawMap({ components, ...scan }, { width, must, compact, status: Boolean(asked) });
  }, [components, scan, width, asked, lit, selected, compact]);
  const every = useMemo(() => {
    const { hidden } = leftOut(scan.outlines);
    return [...scan.edges, ...unreadEdges(scan)].filter((e) => !hidden.has(e.from) && !hidden.has(e.to));
  }, [scan]);

  if (!drawing) return <div ref={holder} className={`w-full ${compact ? "" : "min-h-96"}`} />;
  const chosen = [...drawing.nodes.values()].find((n) => n.path === selected);
  const own = chosen && arrows ? every.filter((e) => e.from === chosen.id || e.to === chosen.id) : [];
  const uses = new Set(own.filter((e) => e.from === chosen?.id).map((e) => e.to));
  const usedBy = new Set(own.filter((e) => e.to === chosen?.id).map((e) => e.from));
  const traced = chosen ? drawing.draw(own) : [];
  const pressable = (id: string, label: string, pressed: boolean) =>
    onSelect && {
      role: "button",
      tabIndex: 0,
      "aria-pressed": pressed,
      "aria-label": label,
      onClick: () => onSelect(id),
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onSelect(id);
      },
    };

  const arrow = (line: Line, kind: "tree" | "uses" | "usedBy"): ReactNode => (
    <path
      key={`${kind}${line.from}-${line.to}`}
      data-link={kind}
      d={line.d}
      strokeWidth={kind === "tree" ? 1.25 : 2}
      strokeDasharray={kind === "usedBy" ? "5 4" : undefined}
      className={kind === "uses" ? "stroke-pen" : "stroke-ink"}
      opacity={kind === "tree" ? (chosen ? 0.12 : status ? 0.3 : 0.5) : 1}
      markerEnd={`url(#arrow-${kind === "uses" ? "pen" : "ink"})`}
    />
  );

  const file = (n: FileNode): ReactNode => {
    const mark = status?.files[n.path];
    const isLit = highlight?.includes(n.path) ?? false;
    const isOn = chosen?.id === n.id;
    const role = uses.has(n.id) && usedBy.has(n.id) ? "both ways" : uses.has(n.id) ? "imported" : usedBy.has(n.id) ? "imports it" : "";
    const faded = chosen && !isOn && !role && !isLit;
    const bar = n.users ? Math.min(9, 2 + n.users * 0.7) : 0;
    const note = drawing.stacked && role ? role : mark ? STATUS_WORD[mark] : n.note;
    return (
      <g
        key={n.id}
        {...pressable(n.path, `${n.path}, ${n.unread ? "not read, " : ""}${mark ? STATUS_WORD[mark] : n.note}`, isOn)}
        data-file={n.path}
        data-lit={isLit || undefined}
        transform={`translate(${n.x} ${n.y})`}
        opacity={faded ? 0.35 : 1}
        className={onSelect ? "group cursor-pointer" : ""}
      >
        <title>{n.path}</title>
        <rect
          width={n.w}
          height={NODE_H}
          rx="2"
          strokeWidth={isOn || isLit ? 2.5 : role ? 1.75 : 1}
          strokeDasharray={n.unread ? "4 3" : undefined}
          className={`${mark ? `fill-${mark}` : status ? "fill-untested" : n.entry && !n.unread ? "fill-ink" : isOn ? "fill-rule" : "fill-paper group-hover:fill-rule"} ${isLit || isOn ? "stroke-pen" : "stroke-ink"}`}
        />
        {bar > 0 && !(n.entry && !status) && <rect width={bar} height={NODE_H} className="fill-ink" />}
        <text x="14" y="17" className={`font-mono text-[12px] font-bold ${n.entry && !status ? "fill-paper" : "fill-ink"}`}>{n.name}</text>
        {mark && <path d={ICON[mark]} transform="translate(14 23)" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="stroke-ink" />}
        <text x={mark ? 30 : 14} y="32" className={`text-[11px] ${n.entry && !status ? "fill-paper" : "fill-ink"} ${drawing.stacked && role ? "font-bold" : ""}`}>{note}</text>
      </g>
    );
  };

  return (
    <div ref={holder} className="w-full">
      <svg
        width={width}
        height={drawing.height}
        role={onSelect ? "group" : "img"}
        aria-label={`Map of the repo's files${highlight?.length ? `. This question is about ${highlight.join(", ")}` : ""}`}
        className="block font-sans"
      >
        <defs>
          {["ink", "pen"].map((color) => (
            <marker key={color} id={`arrow-${color}`} viewBox="0 0 8 8" refX="7.5" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0.5 8 4 0 7.5Z" className={color === "pen" ? "fill-pen" : "fill-ink"} />
            </marker>
          ))}
        </defs>
        {drawing.frames.map((f) => {
          const mark = f.part ? status?.parts[f.part.id] : undefined;
          const isOn = f.part !== null && selected === f.part.id;
          const linked = f.more.filter((i) => uses.has(i) || usedBy.has(i)).length;
          const total = f.files.length + f.more.length;
          return (
            <g key={f.id} transform={`translate(${f.x} ${f.y})`} data-frame={f.id}>
              <rect width={f.w} height={f.h} rx="3" strokeWidth={isOn ? 2.5 : 1} strokeDasharray={f.id === UNREAD_FRAME ? "6 4" : undefined} className={`fill-rule/35 ${isOn ? "stroke-pen" : "stroke-ink/40"}`} />
              <g {...(f.part && pressable(f.part.id, `${f.part.name}, ${mark ? STATUS_WORD[mark] : `${total} ${total === 1 ? "file" : "files"}`}`, isOn))} className={f.part && onSelect ? "group cursor-pointer" : ""}>
                <rect width={f.w} height={f.headH - 3} fill="transparent" />
                <text y="17" className={`text-[13px] font-bold ${f.id === ENTRY_FRAME ? "fill-pen" : "fill-ink"} group-hover:underline`}>
                  {f.title.map((l, i) => <tspan key={i} x="9" dy={i ? 17 : 0}>{l}</tspan>)}
                </text>
                {mark && (
                  <>
                    <path d={ICON[mark]} transform={`translate(9 ${f.headH - 20})`} fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="stroke-ink" />
                    <text x="25" y={f.headH - 10} className="fill-ink text-[12px]">{STATUS_WORD[mark]}</text>
                  </>
                )}
              </g>
              {f.more.length > 0 && (
                <g {...(f.part && pressable(f.part.id, `${f.more.length} more files in ${f.part.name}`, isOn))} className={f.part && onSelect ? "group cursor-pointer" : ""}>
                  <rect y={f.h - 26} width={f.w} height="26" fill="transparent" />
                  <text x="9" y={f.h - 10} className={`fill-ink text-[12px] group-hover:underline ${linked ? "font-bold" : ""}`}>
                    +{f.more.length} more{linked ? ` (${linked} linked)` : ""}
                  </text>
                </g>
              )}
            </g>
          );
        })}
        <g aria-hidden="true" fill="none">
          {arrows && drawing.tree.map((l) => arrow(l, "tree"))}
        </g>
        {[...drawing.nodes.values()].map(file)}
        <g aria-hidden="true" fill="none" className="pointer-events-none">
          {traced.map((l) => arrow(l, l.from === chosen!.id ? "uses" : "usedBy"))}
        </g>
      </svg>
    </div>
  );
}
