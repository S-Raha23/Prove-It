import { UNTRUSTED, askModel, fence, isObject, route, text } from "@/lib/ai";

export const maxDuration = 15;

const INSTRUCTIONS = `You are an examiner choosing the next question in an oral exam about a code repository or a web page. The student has just given a wrong or vague answer. From the remaining questions, choose the one that best probes the same weakness: the same idea, the same part of it, or something that depends on it. If none is related, choose the most general one.

"next": the number of that question.

${UNTRUSTED}`;

export const POST = route(async (body) => {
  const weakness = text(body.weakness, 2_500, 1);
  if (!Array.isArray(body.remaining) || body.remaining.length < 2 || body.remaining.length > 5) return null;
  const count = body.remaining.length;
  const listed = body.remaining.map((q: unknown, i) => {
    if (!isObject(q)) throw new Error("invalid input");
    return `${i + 1}. [${text(q.type, 40)}, ${text(q.component, 100)}] ${text(q.question, 600, 1)}`;
  });
  const wrap = fence();
  const answer = await askModel<{ next: number }>({
    name: "repo-next",
    effort: "none",
    timeouts: [5_000, 6_000],
    instructions: INSTRUCTIONS,
    input: [wrap("last-question-and-answer", weakness), wrap("remaining-questions", listed.join("\n"))].join("\n\n"),
    properties: { next: { type: "integer" } },
    validate: ({ next }) =>
      Number.isInteger(next) && (next as number) >= 1 && (next as number) <= count ? { value: { next: (next as number) - 1 } } : { problem: "not one of the remaining questions" },
  });
  return answer?.value ?? null;
});
