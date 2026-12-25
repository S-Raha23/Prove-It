"use client";

// Temporary page: proves the Python engine works in the browser. Replaced in the next stage.
import { useEffect, useState } from "react";
import { getEngine, type Question } from "@/lib/engine";

type Sample = { id: string; title: string; func: string; inputs: string[]; source: string };

async function loadQuestions(): Promise<{ sample: Sample; questions: Question[] }> {
  const response = await fetch("/samples.json");
  if (!response.ok) throw new Error("Could not load the samples.");
  const [sample] = (await response.json()) as Sample[];
  const result = await getEngine().questions(sample);
  if (!result.ok) throw new Error(result.error);
  return { sample, questions: result.questions };
}

export default function Page() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadQuestions>> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    loadQuestions().then(
      (loaded) => active && setData(loaded),
      (e: unknown) => active && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="mx-auto w-full max-w-3xl p-6">
      <h1 className="text-2xl font-bold">Prove It: engine check</h1>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Starting Python…</p>}
      {data && (
        <>
          <h2 className="mt-4 font-semibold">{data.sample.title}</h2>
          <pre className="overflow-x-auto border p-3 text-sm">{data.sample.source}</pre>
          <ol className="mt-4 space-y-4">
            {data.questions.map((q) => (
              <li key={q.id} className="border p-3 text-sm">
                <p className="font-semibold">
                  {q.id}. Line {q.line}: {q.label}
                </p>
                <pre className="overflow-x-auto">{`- ${q.before}\n+ ${q.after}`}</pre>
                <p>
                  {q.call} returned {q.originalOutput}; now {q.answerKind}: {q.answer}
                  {q.trap && " (trap)"}
                </p>
                <p>{q.why.text}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </main>
  );
}
