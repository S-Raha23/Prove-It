"use client";

import { useEffect, useRef, useState } from "react";
import { drawMap } from "@/lib/ask";
import { RepoError, scanRepo, type Progress } from "@/lib/github";
import { loadExample, type RepoMapData } from "@/lib/prepare";
import { groupByFolder, mapRequest } from "@/lib/repo";
import { Waiting } from "./Waiting";

const EXAMPLE = "pallets/click"; // what public/example-repo.json holds

type Status = Progress | { step: "drawing" } | { step: "example" } | null;

export function RepoStart({ onMap }: { onMap: (map: RepoMapData) => void }) {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<Status>(null);
  const [problem, setProblem] = useState("");
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function scan(link: string) {
    running.current?.abort();
    const control = new AbortController();
    running.current = control;
    const current = () => running.current === control && !control.signal.aborted;
    setProblem("");
    setStatus({ step: "finding" });
    try {
      const scanned = await scanRepo(link, (p) => current() && setStatus(p), control.signal);
      if (!current()) return;
      setStatus({ step: "drawing" });
      const drawn = await drawMap(mapRequest(scanned.name, scanned.description, scanned.readme, scanned.outlines, scanned.edges));
      if (!current()) return;
      onMap({
        scan: scanned,
        summary: drawn?.summary ?? null,
        components: drawn?.components ?? groupByFolder(scanned.outlines.map((o) => o.path)),
      });
    } catch (e) {
      if (!current()) return;
      setProblem(e instanceof RepoError ? e.message : "Something went wrong while reading this repo. Please try again.");
      setStatus(null);
    }
  }

  async function openExample() {
    setProblem("");
    setStatus({ step: "example" });
    const map = await loadExample();
    if (map) return onMap(map);
    setStatus(null);
    setProblem("The saved example didn't load. Check your connection and try again.");
  }

  function cancel() {
    running.current?.abort();
    setStatus(null);
  }

  return (
    <>
      <p className="max-w-prose">Point us at a public repo. We map how its files connect and ask up to 5 questions. AI writes most of them and marks your words. Plain code checks every quote, and running the code settles every prediction.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!status) void scan(url);
        }}
        className="mt-4 space-y-3"
      >
        <div>
          <label htmlFor="repo-url" className="font-semibold">GitHub repo link</label>
          <div className="mt-1 flex flex-col gap-3 sm:flex-row">
            <input
              id="repo-url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setProblem("");
              }}
              disabled={status !== null}
              inputMode="url"
              maxLength={400}
              placeholder="github.com/owner/repo"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              aria-describedby="repo-help"
              className="min-h-11 min-w-0 flex-1 border border-ink/60 bg-paper px-3 py-2 font-mono text-base disabled:opacity-70"
            />
            <button type="submit" disabled={status !== null} className="button-main shrink-0">Scan</button>
          </div>
          <p id="repo-help" className="mt-1 text-sm">Public repos only. Links to a branch work too.</p>
        </div>

        <p className="!mb-2 font-semibold">No repo to hand?</p>
        <button
          type="button"
          disabled={status !== null}
          onClick={() => void openExample()}
          className="button-plain disabled:opacity-70"
        >
          Try the saved example: {EXAMPLE}
        </button>

        <div role="alert">{problem && <p className="break-words border-l-4 border-pen pl-3 font-medium">{problem}</p>}</div>

        {status && (
          <div className="space-y-2">
            {status.step === "finding" && <Waiting>Finding the repo…</Waiting>}
            {status.step === "reading" && (
              <>
                <label htmlFor="reading" className="block">Reading files: {status.done} of {status.total}</label>
                <progress id="reading" value={status.done} max={status.total} className="block h-3 w-full accent-ink" />
              </>
            )}
            {status.step === "drawing" && <Waiting>Working out how the parts fit together…</Waiting>}
            {status.step === "example" ? <Waiting>Opening the saved example…</Waiting> : <button type="button" onClick={cancel} className="min-h-11 underline">Cancel</button>}
          </div>
        )}

        <p className="text-sm">
          Your browser reads the repo straight from GitHub. An outline of its files, a shortened README, the
          pieces of code we ask about and your answers are sent to an AI service.
        </p>
      </form>
    </>
  );
}
