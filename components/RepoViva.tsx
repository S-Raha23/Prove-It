"use client";

import { useEffect, useRef, useState } from "react";
import { judgeWritten, pickNext } from "@/lib/ask";
import type { VivaMap } from "@/lib/prepare";
import { TYPE_NAME, filesOf, isAboutPage, isWeak, isWritten, markBreaks, nameOf, type RepoAnswer, type RepoQuestion } from "@/lib/questions";
import { isUnsure, raiseMark } from "@/lib/viva";
import { RunLabel } from "./Belief";
import { HeadingLink, PageMap } from "./PageMap";
import { RepoMap } from "./RepoMap";
import { AnswerReview, CodePicture, EvidenceLink, SavedNote } from "./RepoReview";
import { Prose } from "./Prose";
import { FollowUp, VivaScreen } from "./VivaScreen";
import { Waiting } from "./Waiting";

const MIN_ANSWER = 10;
const LONGEST_PICK_MS = 4_000; // then the normal order is kept

type Props = { map: VivaMap; questions: RepoQuestion[]; onFinish: (answers: RepoAnswer[]) => void };

export function RepoViva({ map, questions, onFinish }: Props) {
  const [queue, setQueue] = useState(questions);
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState(false); // AI chose the current question
  const [leaving, setLeaving] = useState(false);
  const answers = useRef<RepoAnswer[]>([]);
  const picking = useRef<{ at: number; next: Promise<number | null> } | null>(null);
  const { components } = map;
  const question = queue[index];
  const last = index + 1 === queue.length;

  /** Starts choosing the next question as soon as an answer turns out weak. */
  function probe(answer: RepoAnswer) {
    if (picking.current?.at === index || !isWeak(answer)) return;
    picking.current = { at: index, next: pickNext(components, answer, queue.slice(index + 1)) };
  }

  async function next(answer: RepoAnswer) {
    if (leaving) return;
    answers.current = [...answers.current, answer];
    if (last) return onFinish(answers.current);
    probe(answer);
    let pick: number | null = null;
    if (picking.current?.at === index) {
      setLeaving(true);
      pick = await Promise.race([picking.current.next, new Promise<null>((r) => setTimeout(() => r(null), LONGEST_PICK_MS))]);
      setLeaving(false);
    }
    if (pick !== null) {
      const rest = queue.slice(index + 1);
      const [picked] = rest.splice(pick, 1);
      setQueue([...queue.slice(0, index + 1), picked, ...rest]);
    }
    setChosen(pick !== null);
    setIndex(index + 1);
    window.scrollTo(0, 0);
  }

  const header = (
    <div className="mb-3">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <p className="font-display text-lg font-bold text-pen">Prove It</p>
        <p>Question {index + 1} of {queue.length}</p>
      </div>
      <SavedNote map={map} />
    </div>
  );
  const intro = (
    <div className="mb-2 text-sm">
      <p>
        <span className="font-bold">{TYPE_NAME[question.type]}</span> · {nameOf(components, question.component)}
      </p>
      {chosen && <p>AI chose this question to follow up on your last answer.</p>}
    </div>
  );
  const nextLabel = last ? "See my result" : "Next question";

  if (question.type === "run")
    return (
      <RunLabel value="Verified by running it">
        <VivaScreen
          key={question.id}
          viva={question.viva}
          embed={{
            header,
            intro,
            label: `Code from ${question.code.file}`,
            start: question.code.start,
            end: question.code.start + question.code.lines.length - 1,
            link: <p className="mt-1"><EvidenceLink map={map} at={question.evidence[0]} /></p>,
            next: nextLabel,
          }}
          onFinish={([attempt]) =>
            void next({ question, attempt, skipped: !attempt.given, mark: null, feedback: attempt.feedback, seems: attempt.belief ? `You seem to think: ${attempt.belief.misconception}` : null })
          }
        />
      </RunLabel>
    );
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-10 pt-4 sm:pt-8">
      {header}
      <Ask key={question.id} map={map} question={question} intro={intro} nextLabel={nextLabel} leaving={leaving} onWeak={probe} onNext={next} />
    </main>
  );
}

const PLACEHOLDER = {
  design: "Name what this split protects, and what the alternative would cost",
  trace: "Follow it from function to function, then say what comes out",
  impact: "Say what the caller does with it, and what goes wrong",
  why: "Say what it does and what would happen otherwise",
  change: "Say what is wrong and what it leads to",
  idea: "Say how it works in this case, in your own words",
  reason: "Give the reason, and what the alternative would lead to",
  consequence: "Say what follows, step by step",
};

type AskProps = {
  map: VivaMap;
  question: Exclude<RepoQuestion, { type: "run" }>;
  intro: React.ReactNode;
  nextLabel: string;
  leaving: boolean;
  onWeak: (answer: RepoAnswer) => void;
  onNext: (answer: RepoAnswer) => void;
};

function Ask({ map, question: q, intro, nextLabel, leaving, onWeak, onNext }: AskProps) {
  const [picked, setPicked] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [missing, setMissing] = useState("");
  const [marking, setMarking] = useState(false);
  const [answer, setAnswer] = useState<RepoAnswer | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const verdict = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const against = isAboutPage(q) ? "page" : "code";
  const settled = answer !== null && !marking && answer.followUp?.status !== "open";

  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    if (settled) verdict.current?.focus();
  }, [settled]);

  function finish(result: RepoAnswer) {
    setAnswer(result);
    onWeak(result);
  }

  async function submit(skipped: boolean) {
    if (marking || answer) return;
    setMissing("");
    const base = { question: q, skipped };
    if (skipped || (isWritten(q) && isUnsure(text))) return finish({ ...base, skipped: true, mark: 0 });
    if (q.type === "breaks") {
      if (!picked.length) return setMissing("Tick at least one, or press \"I'm not sure\".");
      return finish({ ...base, picked, mark: markBreaks(q.options, picked) });
    }
    const written = text.trim();
    if (written.length < MIN_ANSWER) {
      field.current?.focus();
      return setMissing(`Write at least ${MIN_ANSWER} characters, or press "I'm not sure".`);
    }
    setMarking(true);
    const reply = await judgeWritten(q, written);
    setMarking(false);
    finish({
      ...base,
      text: written,
      mark: reply?.reasoning ?? null,
      feedback: reply?.feedback,
      seems: reply?.seems,
      followUp: reply?.followUp ? { question: reply.followUp, status: "open" } : undefined,
    });
  }

  async function answerFollowUp(said: string) {
    if (!answer?.followUp || !isWritten(q)) return;
    const asked = answer.followUp;
    setMarking(true);
    const reply = await judgeWritten(q, answer.text!, { question: asked.question, answer: said });
    setMarking(false);
    const mark = reply ? raiseMark(answer.mark, reply.reasoning) : answer.mark;
    setAnswer({
      ...answer,
      mark,
      seems: reply ? (reply.seems ?? (reply.reasoning < 2 ? answer.seems : null)) : answer.seems,
      followUp: { ...asked, answer: said, status: reply ? "done" : "unmarked", feedback: reply?.feedback },
    });
  }

  return (
    <div className="grid items-start gap-5 md:grid-cols-2 md:grid-rows-[auto_1fr] md:gap-x-8">
      <div className="min-w-0 md:col-start-2 md:row-start-1">
        {intro}
        <h1 ref={heading} tabIndex={-1} className="break-words font-display text-xl font-bold outline-none sm:text-2xl"><Prose>{q.question}</Prose></h1>
      </div>

      <div className="min-w-0 md:sticky md:top-6 md:col-start-1 md:row-span-2 md:row-start-1">
        <Picture map={map} question={q} settled={settled} />
      </div>

      <div className="min-w-0 md:col-start-2 md:row-start-2">
        {!answer && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit(false);
            }}
            noValidate
            className="space-y-5"
          >
            {q.type === "breaks" && (
              <fieldset className="min-w-0">
                <legend className="font-semibold">Tick all that apply</legend>
                <p className="text-sm">Go by the imports in the files we read.</p>
                {q.options.map((o) => (
                  <label key={o.id} className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={picked.includes(o.id)}
                      onChange={(e) => setPicked(e.target.checked ? [...picked, o.id] : picked.filter((id) => id !== o.id))}
                      className="size-5 shrink-0 accent-ink"
                    />
                    <span className="min-w-0 break-words">{o.label}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {isWritten(q) && (
              <div>
                <label htmlFor="answer" className="font-semibold">Your answer</label>
                <textarea
                  id="answer"
                  ref={field}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  readOnly={marking}
                  rows={4}
                  maxLength={600}
                  placeholder={PLACEHOLDER[q.type]}
                  className="mt-1 block w-full border border-ink/60 px-3 py-2 text-base placeholder:text-ink/65"
                />
              </div>
            )}
            {missing && <p role="alert" className="font-medium text-pen">{missing}</p>}
            {marking && <div aria-live="polite"><Waiting>{`Marking your answer against the ${against}…`}</Waiting></div>}
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={marking} className="button-main">Check my answer</button>
              <button type="button" disabled={marking} onClick={() => void submit(true)} className="button-plain">I&apos;m not sure</button>
            </div>
          </form>
        )}

        {answer && !settled && (
          <div className="space-y-4">
            <p className="break-words"><span className="font-semibold">You answered:</span> {answer.text}</p>
            <p className="break-words border-l-4 border-ink pl-3"><Prose>{answer.feedback ?? ""}</Prose></p>
            {marking ? (
              <Waiting>{`Marking your answer against the ${against}…`}</Waiting>
            ) : (
              <FollowUp
                question={answer.followUp!.question}
                onAnswer={(said) => void answerFollowUp(said)}
                onSkip={() => setAnswer({ ...answer, followUp: { ...answer.followUp!, status: "skipped" } })}
              />
            )}
          </div>
        )}

        {answer && settled && (
          <section aria-labelledby="verdict" className="space-y-4">
            <h2 id="verdict" ref={verdict} tabIndex={-1} className="font-display text-2xl font-bold outline-none">
              {answer.mark === 2 ? "You know this" : answer.mark === 1 ? "Nearly" : answer.mark === null ? "Not marked" : answer.skipped ? (isAboutPage(q) ? "Here is the idea" : "Here is what happens") : isAboutPage(q) ? "Not what the page says" : "Not what the code does"}
            </h2>
            <AnswerReview map={map} answer={answer} showAnswer={!answer.skipped && isWritten(q)} />
            {leaving && <Waiting>Choosing your next question…</Waiting>}
            <button type="button" disabled={leaving} onClick={() => onNext(answer)} className="button-main">{nextLabel}</button>
          </section>
        )}
      </div>
    </div>
  );
}

/** The map or the code. Nothing here may give the answer away before it is settled. */
function Picture({ map, question: q, settled }: { map: VivaMap; question: AskProps["question"]; settled: boolean }) {
  if ("page" in map)
    return (
      <figure>
        <PageMap map={map} highlight={q.component} compact />
        <figcaption className="mt-2 text-sm">
          Outlined in red: the section this question is about. <HeadingLink page={map.page} id={q.component}>Open it on the page</HeadingLink>
        </figcaption>
      </figure>
    );
  if (q.type !== "breaks") return <CodePicture question={q} answered={settled} tall />;
  const asked = filesOf(q);
  const affected = settled ? q.options.filter((o) => o.affected).map((o) => o.chain[0]) : [];
  return (
    <figure>
      <RepoMap map={map} arrows={settled} highlight={[...asked, ...affected]} selected={settled ? asked[0] : null} compact />
      <figcaption className="mt-2 text-sm">
        {settled ? "Outlined in red: the file, and the ones a change there can reach." : "Outlined in red: the file in the question. The arrows are hidden, because they'd give the answer away."}
      </figcaption>
    </figure>
  );
}
