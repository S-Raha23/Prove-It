"use client";

import { useEffect, useState } from "react";
import { Waiting } from "./Waiting";
import samples from "@/public/samples.json";
import { EngineError, getEngine, type FunctionInfo } from "@/lib/engine";
import { suggestInputs } from "@/lib/ask";
import { errorText, type Viva } from "@/lib/viva";

export type Draft = { source: string; func: string; input: string; sampleId: string };
export type PythonState = "loading" | "ready" | "failed";

const fromSample = (s: (typeof samples)[number]): Draft => ({
  source: s.source,
  func: s.func,
  input: s.inputs[0],
  sampleId: s.id,
});
export const firstDraft = fromSample(samples[0]);

type Problem = { text: string; line?: number };

const chosen = (functions: FunctionInfo[], name: string) => functions.find((f) => f.name === name) ?? functions[0];

/** Turns the engine's reason for refusing the student's input into a next step. */
function inputProblem(fn: FunctionInfo, input: string, reason: string): string {
  const call = `${fn.name}(${input})`;
  if (reason.startsWith("not valid"))
    return "The example input isn't valid Python. Type plain values separated by commas, such as [4, 9, 7] or 'abc', 2.";
  if (reason.startsWith("does not finish")) return `${call} ${reason}. Try a smaller input, or check for an endless loop.`;
  if (reason.startsWith("output is too long")) return `The output of ${call} is too long to predict. Try a smaller input.`;
  if (reason.startsWith("returns None"))
    return `${call} returns None. Choose an input or a function that returns a value; printing doesn't count.`;
  if (reason.startsWith("returns something"))
    return `${call} returns something you couldn't type as an answer. Use a function that returns numbers, text, lists or similar.`;
  if (!input && fn.args.length) return `Type an example input for ${fn.name}. It takes: ${fn.args.join(", ")}.`;
  if (reason === "TypeError")
    return `${call} raised TypeError. ${
      fn.args.length ? `It takes: ${fn.args.join(", ")}.` : "It takes no input, so leave the field empty."
    } Check the number and type of values.`;
  return `${call} raised ${reason}. Try another input, or fix the code.`;
}

type Props = {
  draft: Draft;
  onDraft: (draft: Draft) => void;
  python: PythonState;
  pythonError: string;
  onLoadPython: () => void;
  onStart: (viva: Viva) => void;
};

/** The "Paste a function" tab. */
export function PasteStart({ draft, onDraft, python, pythonError, onLoadPython, onStart }: Props) {
  const [functions, setFunctions] = useState<FunctionInfo[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const { source } = draft;

  // Keep the function list in step with the editor.
  useEffect(() => {
    if (python !== "ready") return;
    let active = true;
    const timer = setTimeout(() => {
      getEngine().analyze({ source }).then(
        (r) => active && setFunctions(r.ok ? r.functions : []),
        () => {}, // Start repeats this check and reports any problem
      );
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [source, python]);

  const edit = (change: Partial<Draft>) => {
    setProblem(null);
    onDraft({ ...draft, ...change });
  };

  // Once the sample's function is gone, its example input no longer fits.
  function editSource(next: string) {
    const sample = samples.find((s) => s.id === draft.sampleId);
    const stale = sample && !next.includes(`def ${sample.func}(`);
    edit({ source: next, ...(stale && { sampleId: "", input: draft.input === sample.inputs[0] ? "" : draft.input }) });
  }

  async function prepare(): Promise<Viva | Problem> {
    const engine = getEngine();
    const read = await engine.analyze({ source });
    if (!read.ok) {
      if (read.error.startsWith("Syntax error")) return { text: `${read.error}. Fix that line, then start again.`, line: read.line };
      if (read.line)
        return {
          text: `${read.error} Remove that import, or use a standard one such as math, collections, itertools or re.`,
          line: read.line,
        };
      return { text: read.error };
    }
    const fn = chosen(read.functions, draft.func);
    const input = draft.input.trim();
    const sample = samples.find((s) => s.id === draft.sampleId && s.func === fn.name);
    const extra = sample ? sample.inputs : fn.args.length ? await suggestInputs(source, fn) : [];
    // An empty field means "suggest some", unless there are none or the function takes no input.
    const own = input || !extra.length ? [input] : [];
    const inputs = [...own, ...extra.filter((text) => text !== input)];

    const made = await engine.questions({ source, func: fn.name, inputs });
    const refused = own.length ? made.rejected?.find((r) => r.input === input) : undefined;
    if (refused) return { text: inputProblem(fn, input, refused.reason) };
    if (!made.ok) return { text: own.length ? made.error : `${made.error} Type your own example input for ${fn.name}.` };
    return { source, func: fn.name, questions: made.questions, testableLines: made.testableLines };
  }

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (busy || python !== "ready") return;
    setBusy(true);
    setProblem(null);
    try {
      const made = await prepare();
      if ("questions" in made) return onStart(made);
      setProblem(made);
    } catch (e) {
      setProblem({ text: errorText(e) });
      if (e instanceof EngineError) onLoadPython();
    }
    setBusy(false);
  }

  const lineCount = source.split("\n").length;
  const field = "mt-1 block scroll-mb-24 w-full border border-ink/60 bg-paper px-3 py-2 font-mono text-base";

  return (
    <>
      <p className="max-w-prose">
        We change one line of your Python. You predict what it returns now, and say why. Running the code decides who&apos;s right, never AI. AI only marks your reasons.
      </p>

      <form onSubmit={start} className="mt-6 space-y-5">
        <div>
          <div role="group" aria-label="Sample code" className="mb-3 flex flex-wrap gap-2">
            {samples.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={draft.sampleId === s.id && source === s.source}
                onClick={() => edit(fromSample(s))}
                className="min-h-9 border border-ink/60 px-3 py-1 text-sm hover:border-ink aria-pressed:bg-ink aria-pressed:text-paper"
              >
                {s.title}
              </button>
            ))}
          </div>
          <label htmlFor="code" className="font-semibold">Your Python code</label>
          <div className="mt-1 max-h-[42dvh] scroll-mb-24 sm:max-h-[55dvh] overflow-y-auto border border-ink/60 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
            <div className="flex font-mono text-sm leading-7">
              <div aria-hidden="true" className="w-10 shrink-0 select-none border-r border-pen/50 py-2 pr-2 text-right text-ink/65">
                {Array.from({ length: Math.max(lineCount, 8) }, (_, i) => (
                  <div key={i} className={problem?.line === i + 1 ? "bg-pen text-paper" : ""}>{i + 1}</div>
                ))}
              </div>
              <textarea
                id="code"
                value={source}
                onChange={(e) => editSource(e.target.value)}
                rows={Math.max(lineCount, 8)}
                wrap="off"
                maxLength={6000}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                className="ruled min-w-0 flex-1 resize-none overflow-x-auto overflow-y-hidden px-3 py-2 text-base leading-7 outline-none sm:text-sm sm:leading-7"
              />
            </div>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          {functions.length > 1 && (
            <label className="block font-semibold">
              Function to test
              <select value={chosen(functions, draft.func).name} onChange={(e) => edit({ func: e.target.value })} className={field}>
                {functions.map((f) => (
                  <option key={f.name}>{f.name}</option>
                ))}
              </select>
            </label>
          )}
          <div>
            <label htmlFor="input" className="font-semibold">Example input</label>
            <input
              id="input"
              value={draft.input}
              onChange={(e) => edit({ input: e.target.value })}
              maxLength={600}
              placeholder="[4, 9, 7]"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              aria-describedby="input-help"
              className={field}
            />
            <p id="input-help" className="mt-1 text-sm">Python values, separated by commas. Leave it empty and AI will suggest some.</p>
          </div>
        </div>

        <div role="alert">
          {problem && <p className="break-words border-l-4 border-pen pl-3 font-medium">{problem.text}</p>}
          {python === "failed" && (
            <div className="border-l-4 border-pen pl-3">
              <p className="font-medium">{pythonError}</p>
              <button type="button" onClick={onLoadPython} className="mt-2 min-h-11 border border-ink px-4 font-semibold">
                Load Python again
              </button>
            </div>
          )}
        </div>

        {busy && <Waiting>Preparing your questions…</Waiting>}
        {/* The button stays at the bottom of the screen, because the code can push it out of sight. */}
        <div className="contents sm:sticky sm:bottom-0 sm:z-10 sm:flex sm:items-center sm:gap-5 sm:border-t sm:border-ink sm:bg-paper sm:py-3">
          <div className="sticky bottom-0 z-10 -mx-4 border-t border-ink bg-paper px-4 py-3 sm:static sm:mx-0 sm:shrink-0 sm:border-0 sm:p-0">
            <button type="submit" disabled={busy || python !== "ready"} className="button-main w-full sm:w-auto">
              {python === "loading" ? "Starting Python…" : "Start my viva"}
            </button>
          </div>
          <p className="mt-3 text-sm sm:mt-0">
            Your code runs in your browser. To mark your reasoning, code and answers are sent to an AI service. Don&apos;t
            paste private code.
          </p>
        </div>
      </form>
    </>
  );
}
