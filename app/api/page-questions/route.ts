import { UNTRUSTED, askModel, fence, isObject, route, text } from "@/lib/ai";
import { MAX_TEXT } from "@/lib/extract";
import { PAGE_TYPES, checkDraft, type PageDraft } from "@/lib/page";

export const maxDuration = 60;

const MAX_WANT = 5;

const INSTRUCTIONS = `You are the examiner in an oral exam about one web page that the student says they have read and understood. Write questions that separate someone who understood its ideas from someone who skimmed it or memorised sentences.

Each question is about an idea, a reason or a consequence. Someone who understood the page can answer in their own words without looking at it. Someone who only finds the right sentence and repeats it should not get full marks.
"idea": describe one concrete case that the page does not give, and ask what the page's idea means for it, or how two of its ideas work together in it.
"reason": ask why something is so, or why it is done this way rather than in an alternative that you name.
"consequence": change one condition, or have someone ignore the point, and ask what follows and why.

Rules:
- The page must settle the answer. Work it out first, step by step, from the text given. If the text doesn't settle it, ask something else. Use "working" for this: at most 60 words of notes the student never sees.
- Never ask what the page says, calls or lists, or about its wording, examples, headings, names, dates, numbers or versions. Never ask for a definition. Never refer to an exercise, example or story on the page as if the student had it in front of them.
- Ask about the central ideas, not side remarks. Ignore adverts, page furniture and credits.
- Use the page's technical terms where it has them. Don't explain the idea before asking about it, and never hint at the answer.
- One thing per question, at most 50 words. It must make sense on its own: name the subject, and don't write "this section", "the page" or "the text".
- Each question is about a different idea. Use all three types if you write three or more.

"evidence": 1 or 2 quotes from the page that settle the answer, the most important first. Each is 5 to 10 words in a row from one sentence (count them; over 14 is thrown away), copied character for character, with nothing left out, joined or corrected. Prefer plain prose to formulas, code and tables. A program checks them, and a question with a wrong quote is thrown away. Never put the quote in the question.
"answer": what a full answer to exactly this question says, about the case in the question and not the page's own example, in your own words, at most 55 words, as statements. Give the reason, not only the result. Don't copy sentences from the page.

${UNTRUSTED}`;

export const POST = route(async (body) => {
  const title = text(body.title, 200, 1);
  if (!Array.isArray(body.sections) || !body.sections.length || body.sections.length > 400 || !Array.isArray(body.ask) || !body.ask.length) return null;
  const sections = body.sections.map((s: unknown) => {
    if (!isObject(s)) throw new Error("invalid input");
    return { id: text(s.id, 12, 1), title: text(s.title, 200), text: text(s.text, MAX_TEXT) };
  });
  const ask = new Set(body.ask);
  const about = sections.filter((s) => ask.has(s.id));
  if (!about.length) return null;
  const want = Number.isInteger(body.want) ? Math.min(Math.max(body.want as number, 1), MAX_WANT) : MAX_WANT;
  const wrap = fence();
  const shown = [wrap("page", [`Title: ${title}`, ...sections.map((s) => `[${s.id}] ${s.title}\n${s.text}`)].join("\n\n"))];
  const where = `Quote and ask about these parts only: ${about.map((s) => `[${s.id}]`).join(", ")}. The rest is there so you understand the whole, and another examiner is asking about it: leave out any idea that is mainly explained there. Prefer different parts.`;

  // Questions that pass are kept across both models; the second one only fills the gap.
  const passed: PageDraft[] = [];
  const reasons: string[] = [];
  await askModel<true>({
    name: "page-questions",
    timeouts: [25_000, 30_000],
    maxTokens: 8_000,
    instructions: INSTRUCTIONS,
    input: [...shown, where, `Write ${want + 1} questions.`].join("\n\n"), // one to spare
    retryInput: () =>
      [
        ...shown,
        where,
        ...(passed.length ? [wrap("questions-already-written", passed.map((q) => q.question).join("\n"))] : []),
        ...(reasons.length ? [`Earlier attempts were thrown away for these reasons: ${[...new Set(reasons)].join("; ")}.`] : []),
        `Write ${want - passed.length + 1} questions about other ideas.`,
      ].join("\n\n"),
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: { type: { type: "string", enum: PAGE_TYPES }, working: { type: "string" }, evidence: { type: "array", items: { type: "string" } }, question: { type: "string" }, answer: { type: "string" } },
          required: ["type", "working", "evidence", "question", "answer"],
          additionalProperties: false,
        },
      },
    },
    validate: ({ questions }) => {
      if (!Array.isArray(questions)) return { problem: "wrong shape" };
      for (const q of questions) {
        const good = isObject(q) ? checkDraft(about, { type: q.type, question: q.question, answer: q.answer, evidence: q.evidence }) : "wrong shape";
        if (typeof good !== "string") passed.push(good);
        else {
          reasons.push(good);
          console.warn(`AI question dropped: route=page-questions reason="${good}"`);
        }
      }
      return passed.length < want ? { problem: "questions failed the evidence check" } : { value: true };
    },
  });
  return passed.length ? { questions: passed } : null;
}, 120_000);
