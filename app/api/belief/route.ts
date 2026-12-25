import { MAX_SOURCE, MAX_STUDENT_TEXT, UNTRUSTED, askModel, fence, isObject, route, text } from "@/lib/ai";

export const maxDuration = 30;

const INSTRUCTIONS = `You are an examiner in an oral exam about Python. A student was shown a program and predicted wrongly what one call does. Work out the program they seem to have in their head: the same program with ONE line edited, which would really produce the student's wrong answer for that call. Your proposals will be run, and any that do not give exactly the student's answer are thrown away.

"candidates": up to 6 different edits, most likely first.
- Start from the student's own reason. Which line are they misreading, and what do they seem to believe it does? Write that belief as code.
- Then consider other ordinary misreadings of this program: not noticing the recent change, a boundary treated the wrong way, a condition or operator misread, a loop that covers too few or too many items, a branch taken or skipped, an update believed to happen or not to happen, an early or late return.
- Aim for edits that give exactly the student's answer for this call. A quick check is enough, because every edit will be run. If you are unsure between two versions of the same belief, include both.
- Every edit must be compatible with what the student wrote. If their reason says a line runs, a branch is taken or an item is reached, never propose an edit where that does not happen, even if it would give their answer. Fewer edits, or a less exact one, is better than a belief they clearly do not hold.
- Propose only beliefs a real learner could plausibly hold. No conditions that just happen to fit, such as odd or even numbers or particular values, unless the student mentions them.
- "line" is the number of the line to edit. "replacement" is that whole line after the edit, without indentation. It must stay one line and fit the lines around it: a line that opens a block must still open a block. To express that a line does nothing, use "pass".
- Never write the student's answer into the code, for example by returning or assigning it as a fixed value. That explains nothing.
- "misconception" is what the student seems to think the program does at that line, in one plain sentence of at most 12 words. Describe behaviour: when a branch runs, what a loop covers, what an update does, such as "The loop stops at the first match." or "The first branch runs when the list is empty." Do not turn it into a claim about the input, because the student may have the input right and the consequence wrong. It must not contradict anything they wrote. Do not begin with "You" or "The student", and do not mention edits, answers or line numbers.

"inputs": up to 10 argument strings for the same function, for a second question that tests your theory.
- Choose inputs where the program and your most likely edits return DIFFERENT values. A quick check is enough, because they will be run too. Vary them, so that some would expose each candidate. 6 is plenty.
- Each is exactly what goes between the parentheses of a call, as Python literals only, such as "[1, 2], 3". Do not repeat the original call. Keep them tiny enough to work out by hand, with short results and no errors.

${UNTRUSTED}`;

type Candidate = { line: number; replacement: string; misconception: string };

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const FIXED_RETURN = /^return\s+(\(?-?[\d.]+\)?|True|False|None|(["']).*\2|\[[^a-zA-Z]*\]|\([^a-zA-Z]*\)|\{[^a-zA-Z]*\})\s*(#.*)?$/;

/** The one line that differs between the student's code and the program they were asked about. */
function recentChange(source: string, program: string): string {
  const before = source.replace(/\r\n/g, "\n").split("\n");
  const after = program.split("\n");
  const at = after.findIndex((row, i) => row !== before[i]);
  return at < 0 ? "" : `Line ${at + 1} was recently changed.\nBefore: ${(before[at] ?? "").trim()}\nNow: ${after[at].trim()}`;
}

export const POST = route(async (body) => {
  const source = text(body.source, MAX_SOURCE, 1);
  const program = text(body.program, MAX_SOURCE + 200, 1).replace(/\r\n/g, "\n");
  const func = text(body.func, 200, 1);
  const input = text(body.input, MAX_STUDENT_TEXT);
  const actual = text(body.actual, 200, 1);
  const prediction = text(body.prediction, MAX_STUDENT_TEXT, 1);
  const reason = text(body.reason, MAX_STUDENT_TEXT, 1);
  const failed = body.failed === undefined ? [] : body.failed;
  if (!Array.isArray(failed) || failed.length > 6) return null;
  const rejected = failed.map((f: unknown) => {
    if (!isObject(f) || typeof f.line !== "number") throw new Error("invalid input");
    return { line: f.line, replacement: text(f.replacement, 200, 1) };
  });

  const rows = program.split("\n");
  const wrap = fence();
  const seen = new Set(rejected.map((f) => `${f.line}:${squash(f.replacement)}`));

  const usable = (c: unknown): c is Candidate => {
    if (!isObject(c) || typeof c.line !== "number" || !Number.isInteger(c.line)) return false;
    if (typeof c.replacement !== "string" || typeof c.misconception !== "string") return false;
    const row = rows[c.line - 1]?.trim();
    const next = c.replacement.trim();
    const words = c.misconception.trim().split(/\s+/).length;
    if (!row || !next || next.includes("\n") || next.length > 200 || next === row) return false;
    if (!c.misconception.trim() || words > 15 || c.misconception.length > 200) return false;
    // A fixed answer would "reproduce" anything, unless that line already returned a fixed value.
    if (FIXED_RETURN.test(next) && !FIXED_RETURN.test(row)) return false;
    const key = `${c.line}:${squash(next)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  const answer = await askModel<{ candidates: Candidate[]; inputs: string[] }>({
    name: "belief",
    // The engine runs in the browser, which sends back the first model's candidates when none matched.
    alreadyFailed: rejected.length ? "no candidate gave the student's answer" : undefined,
    effort: "none", // every edit is run anyway, so a fast reply beats a careful one
    instructions: INSTRUCTIONS,
    input: [
      wrap("program", rows.map((row, i) => `${String(i + 1).padStart(3)} | ${row}`).join("\n")),
      wrap("recent-change", recentChange(source, program)),
      wrap("call", `${func}(${input})`),
      `What the program really does for this call, from a real run: ${wrap("actual", actual)}`,
      `What the student predicted. Your edits must produce exactly this: ${wrap("student-prediction", prediction)}`,
      wrap("student-reason", reason),
      ...(rejected.length
        ? [
            `These edits were run and did NOT give the student's answer. Work out why, then propose different ones:\n${wrap(
              "failed-edits",
              rejected.map((f) => `line ${f.line}: ${f.replacement}`).join("\n"),
            )}`,
          ]
        : []),
    ].join("\n\n"),
    properties: {
      candidates: {
        type: "array",
        items: {
          type: "object",
          properties: { line: { type: "integer" }, replacement: { type: "string" }, misconception: { type: "string" } },
          required: ["line", "replacement", "misconception"],
          additionalProperties: false,
        },
      },
      inputs: { type: "array", items: { type: "string" } },
    },
    validate: ({ candidates, inputs }) => {
      if (!Array.isArray(candidates) || !Array.isArray(inputs)) return { problem: "wrong shape" };
      const kept = candidates.filter(usable).slice(0, 6);
      if (!kept.length) return { problem: "no usable candidates" };
      const texts = inputs.filter((i): i is string => typeof i === "string" && i.length <= 200).map((i) => i.trim());
      return {
        value: {
          candidates: kept.map((c) => ({ line: c.line, replacement: c.replacement.trim(), misconception: squash(c.misconception) })),
          inputs: [...new Set(texts)].filter((i) => i !== input.trim()).slice(0, 10),
        },
      };
    },
  });
  // `final`: the fallback model has had its one try, so the browser must not ask again.
  return answer && { ...answer.value, final: answer.usedFallback };
});
