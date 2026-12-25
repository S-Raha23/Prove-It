import { MAX_SOURCE, UNTRUSTED, askModel, fence, route, text } from "@/lib/ai";

export const maxDuration = 30;

const INSTRUCTIONS = `You choose example inputs for a small Python function, so a student can predict its output by hand.

Return up to 6 argument strings. Each is exactly what would go between the parentheses of a call, written as Python literals only: for example "[1, 2], 3" or "'abc'". No variable names, function calls, keyword arguments or expressions.
- Together they should reach different branches and edge cases, such as ties, empty input, or a value that is not found.
- Keep them tiny: lists of at most 5 items, numbers below 20, strings below 8 characters.
- Every input must finish quickly, return a value rather than raise an error, and give an output shorter than 40 characters.
- Put the most ordinary input first.

${UNTRUSTED}`;

export const POST = route(async (body) => {
  const source = text(body.source, MAX_SOURCE, 1);
  const func = text(body.func, 200, 1);
  if (!Array.isArray(body.args) || body.args.length > 20) return null;
  const args = body.args.map((a) => text(a, 100));
  const wrap = fence();

  const answer = await askModel<{ inputs: string[] }>({
    name: "inputs",
    instructions: INSTRUCTIONS,
    input: [wrap("function-name", func), wrap("parameters", args.join(", ") || "(none)"), wrap("student-code", source)].join("\n\n"),
    properties: { inputs: { type: "array", items: { type: "string" } } },
    validate: ({ inputs }) => {
      if (!Array.isArray(inputs)) return { problem: "wrong shape" };
      const usable = inputs.filter((i): i is string => typeof i === "string" && i.trim() !== "" && i.length <= 200);
      const unique = [...new Set(usable.map((i) => i.trim()))].slice(0, 6);
      return unique.length ? { value: { inputs: unique } } : { problem: "empty reply" };
    },
  });
  return answer?.value ?? null;
});
