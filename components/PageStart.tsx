"use client";

import { useEffect, useRef, useState } from "react";
import { readWebPage } from "@/lib/ask";
import { pageComponents } from "@/lib/page";
import { EXAMPLE_PAGE, loadExamplePage, type PageMapData } from "@/lib/prepare";
import { Waiting } from "./Waiting";

export function PageStart({ onMap }: { onMap: (map: PageMapData) => void }) {
  const [url, setUrl] = useState("");
  const [problem, setProblem] = useState("");
  const [reading, setReading] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function read() {
    if (!url.trim()) return setProblem("Paste a link to a web page first.");
    const control = new AbortController();
    running.current = control;
    setProblem("");
    setReading(true);
    const reply = await readWebPage(url, control.signal);
    if (control.signal.aborted) return;
    setReading(false);
    if ("error" in reply) return setProblem(reply.error);
    onMap({ page: reply.page, components: pageComponents(reply.page) });
  }

  async function openExample() {
    setProblem("");
    setReading(true);
    const map = await loadExamplePage();
    setReading(false);
    if (map) onMap(map);
    else setProblem("The saved example didn't load. Check your connection and try again.");
  }

  return (
    <>
      <p className="max-w-prose">Point us at an article or a docs page you&apos;ve read. We ask up to 5 questions about its ideas. AI writes them and marks your answers. Plain code checks that every quote is really on the page.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!reading) void read();
        }}
        noValidate
        className="mt-5 space-y-4"
      >
        <div>
          <label htmlFor="page-url" className="font-semibold">Web page link</label>
          <div className="mt-1 flex flex-col gap-3 sm:flex-row">
            <input
              id="page-url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setProblem("");
              }}
              disabled={reading}
              inputMode="url"
              maxLength={2000}
              placeholder="https://example.com/article"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              aria-describedby="page-help"
              className="min-h-11 min-w-0 flex-1 border border-ink/60 bg-paper px-3 py-2 font-mono text-base disabled:opacity-70"
            />
            <button type="submit" disabled={reading} className="button-main shrink-0">Read</button>
          </div>
          <p id="page-help" className="mt-1 text-sm">Public https pages only.</p>
        </div>

        <div>
          <p className="mb-2 font-semibold">No page to hand?</p>
          <button type="button" disabled={reading} onClick={() => void openExample()} className="button-plain disabled:opacity-70">
            Try the saved example: {EXAMPLE_PAGE.title}
          </button>
        </div>

        <div role="alert">{problem && <p className="break-words border-l-4 border-pen pl-3 font-medium">{problem}</p>}</div>

        {reading && (
          <div className="space-y-2">
            <Waiting>Reading the page…</Waiting>
            <button type="button" onClick={() => { running.current?.abort(); setReading(false); }} className="min-h-11 underline">Cancel</button>
          </div>
        )}

        <p className="text-sm">
          Our server reads the page. Its text and your answers are sent to an AI service, so don&apos;t use a private link.
        </p>
      </form>
    </>
  );
}
