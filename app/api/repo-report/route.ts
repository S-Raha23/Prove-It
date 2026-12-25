import { UNTRUSTED, askModel, fence, isObject, route, text } from "@/lib/ai";
import { NOTHING_PROVEN } from "@/lib/questions";

export const maxDuration = 30;

const INSTRUCTIONS = `You sum up a short oral exam about a code repository or a web page, for the student who took it. Use only the results given. The marks are final: 2 is clear, 1 is partly there, 0 is not there yet, "not marked" means nothing can be said about it.

"understands": one plain sentence of at most 35 words, to the student as "you", naming the specific behaviour or parts they explained well. The text of flow steps and options was given to the student, so an order or a choice shows understanding only if its mark is 2. If nothing got a 2, name the best true thing they wrote in an answer marked 1. Never credit anything from an answer marked 0: it was wrong, even where it sounds close.
"misunderstands": one plain sentence of at most 35 words on the most important idea they seem to have wrong or left vague. Say "you seem to", never that you know what they think. If every mark is 2, say that no misunderstanding showed up in these questions.
Be kind, direct and specific. Don't praise vaguely. Don't mention marks, numbers or AI, or claim anything about parts that weren't asked about.

${UNTRUSTED}`;

export const POST = route(async (body) => {
  if (!Array.isArray(body.results) || !body.results.length || body.results.length > 5) return null;
  const results = body.results.map((r: unknown, i) => {
    if (!isObject(r)) throw new Error("invalid input");
    return [
      `Question ${i + 1} (${text(r.type, 40)}, about ${text(r.component, 100)}): ${text(r.question, 800, 1)}`,
      `The truth: ${text(r.truth, 800)}`,
      `Student's answer: ${text(r.answer, 1_500)}`,
      `Mark: ${text(r.mark, 40, 1)}`,
      `Their apparent idea: ${text(r.seems, 400) || "none noted"}`,
    ].join("\n");
  });
  const wrap = fence();
  const answer = await askModel<{ understands: string; misunderstands: string }>({
    name: "repo-report",
    instructions: INSTRUCTIONS,
    input: wrap("results", results.join("\n\n")),
    properties: { understands: { type: "string" }, misunderstands: { type: "string" } },
    validate: ({ understands, misunderstands }) => {
      const good = (s: unknown): s is string => typeof s === "string" && s.trim() !== "" && s.length <= 500;
      return good(understands) && good(misunderstands) ? { value: { understands: understands.trim(), misunderstands: misunderstands.trim() } } : { problem: "wrong shape" };
    },
  });
  if (!answer) return null;
  // With no mark above 0 there is nothing to credit, so plain code says so.
  const credit = body.results.some((r) => isObject(r) && (r.mark === "1" || r.mark === "2"));
  return credit ? answer.value : { ...answer.value, understands: NOTHING_PROVEN };
});
