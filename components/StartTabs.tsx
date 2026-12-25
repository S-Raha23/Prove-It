"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

export type StartTab = "repo" | "paste";
const TABS: { id: StartTab; label: string }[] = [
  { id: "repo", label: "GitHub repo" },
  { id: "paste", label: "Paste a function" },
];

type Props = { tab: StartTab; onTab: (tab: StartTab) => void; repo: ReactNode; paste: ReactNode };

export function StartTabs({ tab, onTab, repo, paste }: Props) {
  const buttons = useRef<Partial<Record<StartTab, HTMLButtonElement | null>>>({});
  const onKey = (event: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "repo" : event.key === "End" ? "paste" : tab === "repo" ? "paste" : "repo";
    onTab(next);
    buttons.current[next]?.focus();
  };
  const panels = { repo, paste };

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
      <p className="font-display text-lg font-bold text-pen">Prove It</p>
      <h1 className="mt-2 text-balance font-display text-3xl font-bold leading-tight sm:text-5xl">
        You submitted the code. Can you prove you understand it?
      </h1>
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
            className={`-mb-px min-h-11 border px-4 font-semibold ${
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
