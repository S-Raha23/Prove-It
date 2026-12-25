"use client";

import type { ReactNode } from "react";
import type { RepoMapData } from "@/lib/prepare";
import { answerText, githubLink, markText, score, seemsFromOrder, seemsFromPicks, statusOf, type Evidence, type RepoAnswer, type RepoQuestion } from "@/lib/questions";
import { Source } from "./Belief";
import { CodeSheet, StatusTag } from "./CodeSheet";
import { Verdict } from "./Verdict";

export function SavedNote({ map }: { map: RepoMapData }) {
  if (!map.saved) return null;
  return (
    <p className="mt-2 text-sm">
      <span className="mr-2 inline-block border border-ink px-2 py-0.5 text-xs font-semibold">Saved example</span>
      Scanned on {map.saved.date}. Your answers are marked live.
    </p>
  );
}

const lineWords = ({ start, end }: Pick<Evidence, "start" | "end">) => (end > start ? `lines ${start} to ${end}` : `line ${start}`);

export function GitHubLink({ map, at }: { map: RepoMapData; at: Pick<Evidence, "file" | "start" | "end"> }) {
  return (
    <a href={githubLink(map.scan.name, map.scan.commit, at)} target="_blank" rel="noreferrer" className="text-sm underline [overflow-wrap:anywhere]">
      {at.file}, {lineWords(at)} on GitHub
    </a>
  );
}

/** A piece of a real file with its name and line numbers. */
export function CodePicture({ question, answered, className }: { question: RepoQuestion & { type: "change" | "why" | "run" }; answered: boolean; className?: string }) {
  const { code } = question;
  const edit = question.type === "change" ? question.edit : null;
  const lines = edit ? code.lines.map((l, i) => (code.start + i === edit.line ? edit.after : l)) : code.lines;
  return (
    <figure className="min-w-0 bg-paper">
      <figcaption className="mb-1 break-all font-mono text-xs sm:text-sm">{code.file}</figcaption>
      <CodeSheet
        source={lines.join("\n")}
        first={code.start}
        label={`Code from ${code.file}`}
        startAt={question.type === "why" ? question.evidence[0].start : undefined}
        change={edit && answered ? { id: edit.line, line: edit.line, before: edit.before.trim(), after: edit.after.trim() } : undefined}
        marked={answered && question.type === "why" ? question.evidence[0] : undefined}
        className={className}
      />
    </figure>
  );
}

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2 p-3">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </div>
  );
}

const plain = "break-words";

/** AI text with `code` set in the code font. Everything stays text. */
export function Prose({ children }: { children: string }) {
  return children.split(/`([^`\n]+)`/).map((part, i) => (i % 2 ? <code key={i} className="font-mono text-[0.9em]">{part}</code> : part));
}

/** What they seem to think, from the answer itself or from the examiner. */
function idea(a: RepoAnswer): string | null {
  const { question: q } = a;
  if (a.skipped) return null;
  if (q.type === "breaks") return seemsFromPicks(q.options, a.picked ?? []);
  if (q.type === "flow") return seemsFromOrder(q.steps, a.order ?? []);
  return a.seems ?? null;
}

function Comparison({ map, answer: a }: { map: RepoMapData; answer: RepoAnswer }) {
  const { question: q } = a;
  const thought = idea(a);
  const isAi = q.type !== "breaks";
  return (
    <section aria-label="The code and your answer" className="grid divide-y divide-ink border-2 border-ink sm:grid-cols-2 sm:divide-x sm:divide-y-0">
      <Column title="What the code does">
        {isAi && <Source of="ai" />}
        <p className={plain}><Prose>{q.answer}</Prose></p>
        {q.type !== "flow" && q.evidence.slice(0, 3).map((e) => <p key={`${e.file}:${e.start}`}><GitHubLink map={map} at={e} /></p>)}
      </Column>
      <Column title="What you seem to think it does">
        {(q.type === "why" || q.type === "change") && thought && <Source of="ai" />}
        <p className={plain}>{thought ? <Prose>{thought}</Prose> : (a.skipped ? "You said you weren't sure, so there's nothing to compare yet." : "Your answer didn't show a clear idea of this yet.")}</p>
      </Column>
    </section>
  );
}

/** How the answer was decided, and the mark. */
function Decision({ answer: a }: { answer: RepoAnswer }) {
  const { type } = a.question;
  const s = score(a);
  const words = { "0": "Not there yet", "1": "Partly there", "2": "Clear", "not marked": "" }[markText(a)];
  if (s === null)
    return (
      <p className="border-l-4 border-ink pl-3">
        AI couldn&apos;t mark this answer just now, so it doesn&apos;t count. Compare it with what the code does.
      </p>
    );
  return (
    <div className="space-y-2">
      {!(a.skipped && (type === "why" || type === "change")) && <Source of={type === "breaks" ? "graph" : type === "run" ? "run" : "lines"} />}
      <p className="flex flex-wrap items-center gap-2">
        <span className={`px-2 py-0.5 bg-${statusOf(s)}`}><StatusTag status={statusOf(s)} /></span>
        <span className="font-semibold">{words}</span>
      </p>
    </div>
  );
}

/** Everything shown once a question is settled. Used after answering and on the result page. */
export function AnswerReview({ map, answer: a, showAnswer = false }: { map: RepoMapData; answer: RepoAnswer; showAnswer?: boolean }) {
  const { question: q } = a;
  if (q.type === "run" && a.attempt)
    return (
      <div className="space-y-4">
        {showAnswer && a.attempt.reason && <p className={plain}><span className="font-semibold">You wrote:</span> {a.attempt.reason}</p>}
        <Verdict attempt={a.attempt} />
        <GitHubLink map={map} at={q.evidence[0]} />
      </div>
    );
  const weak = a.mark !== 2;
  return (
    <div className="space-y-4">
      {showAnswer && q.type !== "breaks" && <p className={`whitespace-pre-line ${plain}`}><span className="font-semibold">You answered:</span> {q.type === "flow" ? "\n" : ""}{answerText(a)}</p>}
      <Decision answer={a} />
      {a.feedback && (
        <div className="space-y-2 border-l-4 border-ink pl-3">
          <p className={plain}><Prose>{a.feedback}</Prose></p>
          {a.followUp?.answer && !showAnswer && <p className={plain}><span className="font-semibold">Your follow-up answer:</span> {a.followUp.answer}</p>}
          {a.followUp?.feedback && <p className={plain}><Prose>{a.followUp.feedback}</Prose></p>}
          {a.followUp?.status === "unmarked" && <p>Your follow-up wasn&apos;t marked this time, so your mark stays the same.</p>}
        </div>
      )}
      {weak && <Comparison map={map} answer={a} />}

      {q.type === "breaks" && (
        <ul className="divide-y divide-rule border-y border-rule">
          {q.options.map((o) => {
            const ticked = a.picked?.includes(o.id) ?? false;
            const first = q.evidence.find((e) => e.file === o.chain[0]);
            return (
              <li key={o.id} className="space-y-1 py-2">
                <p className={plain}>
                  <span className="font-semibold">{o.label}</span>: {o.affected ? "affected" : "not affected"}.
                  {!a.skipped && ` You ${ticked ? "ticked" : "didn't tick"} it${ticked === o.affected ? "" : ", which is a miss"}.`}
                </p>
                {o.affected && (
                  <p className="break-all font-mono text-xs">{o.chain.join(" imports ")}</p>
                )}
                {first && <GitHubLink map={map} at={first} />}
              </li>
            );
          })}
        </ul>
      )}
      {q.type === "flow" && (
        <div className="space-y-2">
          <p className="font-semibold">The order in the code</p>
          <ol className="list-decimal space-y-2 pl-6">
            {q.steps.map((s) => (
              <li key={s.text} className={plain}>
                {s.text}
                <br />
                <GitHubLink map={map} at={s.evidence} />
              </li>
            ))}
          </ol>
        </div>
      )}
      {q.type === "change" && (
        <dl className="grid divide-y divide-rule border border-rule">
          {([["The real line", q.edit.before], ["The line you saw, edited by AI", q.edit.after]] as const).map(([title, line]) => (
            <div key={title} className="min-w-0 p-3">
              <dt className="text-sm">{title}</dt>
              <dd className="break-words font-mono text-sm font-bold">{q.edit.line} {line.trim()}</dd>
            </div>
          ))}
        </dl>
      )}
      {!weak && q.type !== "breaks" && q.type !== "flow" && <GitHubLink map={map} at={q.evidence[0]} />}
    </div>
  );
}
