import { MAX_SOURCE, MAX_STUDENT_TEXT, UNTRUSTED, askModel, fence, isObject, route, text } from "@/lib/ai";

export const maxDuration = 30;

const INSTRUCTIONS = `You write the summary at the end of a practice oral exam about a student's Python code. In each question one line was changed and the student predicted the result and explained why.

Write exactly one plain sentence for each field, speaking to the student as "you":
- "understands": what the results show they understand. If they show nothing yet, say so kindly.
- "gap": the most important gap the results show. If there is none, say no gap showed up in the lines tested.
- "practise": one concrete thing to practise next, connected to this code.

Some results include "Seems to think": an idea that would explain the wrong answer. It was turned into code and run, and it reproduced the student's exact answer. A second question then tested it:
- confirmed: the student's next answer matched that idea too. This is the most important gap.
- fixed: the student got the test right. Give them credit for it, and do not call it a gap.
- unclear: the theory was not settled. Mention it only tentatively.
When you use one, say "you seem to think" or "you seemed to think". Never claim to know what the student thinks.

Use only the results supplied. The results are verified: never contradict them. Do not claim anything about lines that were not tested, who wrote the code, or cheating. A correct prediction with a reasoning mark of 0 is not evidence of understanding. A reasoning mark of "not marked" means only the prediction is known. Mention line numbers or ideas from the code. Keep each sentence under 30 words. Do not mention marks or AI.

${UNTRUSTED}`;

function belief(v: unknown): string[] {
  if (v === undefined) return [];
  if (!isObject(v) || typeof v.line !== "number" || !["fixed", "confirmed", "unclear"].includes(String(v.status)))
    throw new Error("invalid input");
  return [`Seems to think (about line ${v.line}): ${text(v.misconception, 200, 1)} Status: ${v.status}`];
}

export const POST = route(async (body) => {
  const source = text(body.source, MAX_SOURCE, 1);
  if (!Array.isArray(body.results) || !body.results.length || body.results.length > 5) return null;
  const wrap = fence();
  const results = body.results.map((r: unknown, i) => {
    if (!isObject(r) || typeof r.line !== "number" || typeof r.correct !== "boolean") throw new Error("invalid input");
    const mark = r.reasoning === 0 || r.reasoning === 1 || r.reasoning === 2 ? `${r.reasoning} out of 2` : "not marked";
    return wrap(
      `result-${i + 1}`,
      [
        `Line ${r.line} was: ${text(r.before, 1_000)}`,
        `Line ${r.line} was changed to: ${text(r.after, 1_000)}`,
        `Call: ${text(r.call, 800)}`,
        `Student predicted: ${text(r.predicted, MAX_STUDENT_TEXT)}`,
        `What happened: ${text(r.actual, 200)}`,
        `Prediction: ${r.correct ? "right" : "wrong"}`,
        `Reasoning mark: ${mark}`,
        ...belief(r.belief),
        `Student's reason: ${text(r.reason, MAX_STUDENT_TEXT) || "(none)"}`,
      ].join("\n"),
    );
  });

  const answer = await askModel<{ understands: string; gap: string; practise: string }>({
    name: "report",
    instructions: INSTRUCTIONS,
    input: [wrap("student-code", source), ...results].join("\n\n"),
    properties: { understands: { type: "string" }, gap: { type: "string" }, practise: { type: "string" } },
    validate: ({ understands, gap, practise }) => {
      const sentence = (v: unknown): v is string => typeof v === "string" && v.trim() !== "" && v.length <= 400;
      return sentence(understands) && sentence(gap) && sentence(practise)
        ? { value: { understands: understands.trim(), gap: gap.trim(), practise: practise.trim() } }
        : { problem: "wrong shape" };
    },
  });
  return answer?.value ?? null;
});
