"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

export type StartTab = "repo" | "paste" | "page";
const TABS: { id: StartTab; label: string }[] = [
  { id: "repo", label: "GitHub repo" },
  { id: "paste", label: "Paste a function" },
  { id: "page", label: "Website" },
];

type Props = { tab: StartTab; onTab: (tab: StartTab) => void; repo: ReactNode; paste: ReactNode; page: ReactNode };

export function StartTabs({ tab, onTab, repo, paste, page }: Props) {
  const buttons = useRef<Partial<Record<StartTab, HTMLButtonElement | null>>>({});
  const onKey = (event: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const at = TABS.findIndex((t) => t.id === tab);
    const to = event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : at + (event.key === "ArrowRight" ? 1 : -1);
    const next = TABS[(to + TABS.length) % TABS.length].id;
    onTab(next);
    buttons.current[next]?.focus();
  };
  const panels = { repo, paste, page };

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
      <p className="font-display text-lg font-bold text-pen">Prove It</p>
      <h1 className="mt-2 text-balance font-display text-3xl font-bold leading-tight sm:text-5xl">
        {tab === "page" ? "You read the page." : "You submitted the code."} Can you prove you understand it?
      </h1>
      <p className="mt-3 max-w-prose text-lg">
        {tab === "page"
          ? "Reading something isn't the same as understanding it. Find the ideas you can't explain before someone else asks."
          : "AI makes it easy to hand in code that works. Find the lines you can't explain before your viva or interview does."}
      </p>
      <div role="tablist" aria-label="What to work on" onKeyDown={onKey} className="mt-6 flex border-b border-ink">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            ref={(el) => void (buttons.current[id] = el)}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => onTab(id)}
            className={`-mb-px min-h-11 border px-2.5 text-sm font-semibold sm:px-4 sm:text-base ${
              tab === id ? "border-ink border-b-paper bg-paper" : "border-transparent underline-offset-4 hover:underline"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* Both stay mounted, so switching tabs never loses typed code or a scan in progress. */}
      {TABS.map(({ id }) => (
        <div key={id} role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={tab !== id} className="pt-5">
          {panels[id]}
        </div>
      ))}
    </main>
  );
}
