import { UNTRUSTED, askModel, fence, isObject, route, text, type Json } from "@/lib/ai";
import { readListing } from "@/lib/listing";
import { MAX_EXCERPT, WRITTEN, locate, makeEdit, type Code, type Evidence, type WrittenType } from "@/lib/questions";
import { MAX_MAP_CHARS } from "@/lib/repo";

export const maxDuration = 60;

const TIMEOUTS: [number, number] = [25_000, 30_000]; // inside maxDuration
const isType = (v: unknown): v is WrittenType => WRITTEN.includes(v as WrittenType);
const whole = (v: unknown): v is number => Number.isInteger(v);
/** How many functions each type looks at. */
const SPOTS: Record<WrittenType, [number, number]> = { design: [1, 3], trace: [2, 4], impact: [2, 3], why: [1, 1], change: [1, 1] };
/** These are only fair if the functions really call each other. */
const isCalled = (type: WrittenType) => type === "trace" || type === "impact";
const MAX_PLACES = 6;

// ---------- step 1: choose the places ----------

const CHOOSE = `You are preparing a technical oral exam for a developer who says they wrote this repository. Choose the places in it most worth asking about. You see its parts, file outlines ("kind name:line"), imports, and which functions call which, but not the code. The code of the places you choose will be fetched next.

Pick places whose understanding separates the author from someone who only skimmed: the central behaviour, where data is transformed, where state is kept or changed, where a decision is made, where a failure is handled or passed on. Avoid tests, examples, config, type-only declarations, constants, re-export files, thin wrappers and boilerplate. Prefer a function whose name suggests real logic over a whole class.

Each place has:
"type":
- "trace": one input or state followed through several functions, where what one returns, raises or stores decides what the next does. 2 to 4 spots, in the order they run, from different files if possible. Each spot must be joined to another of them by a listed call.
- "impact": one function with a contract its callers rely on (what it returns, raises or guarantees), and 1 or 2 functions that call it. The function first, then its callers. They must be joined by listed calls.
- "design": 1 to 3 functions or classes, together at the heart of the architecture, where responsibility is deliberately placed or split: who owns state, who validates, who handles errors, what is kept apart from what, where extension is possible.
- "why": one function or class where a decision is likely to be visible in its code, such as an order of checks, a copy, a cache, a lock, a fallback, a retry limit or cleanup.
- "change": one function with real logic (conditions, loops, retries, parsing, limits, fallbacks) where a one-line slip would cause a bug worth knowing.
"component": the number of the part it belongs to.
"focus": one short sentence on the understanding it should test.
"spots": each with "file" (its number in the list) and "line" (copied from the outline of that file). Exactly one spot for "why" and "change".

Give one place of each type first, then one more of the type this repository suits best. Leave out "trace" and "impact" only if no listed call suits them. Use different functions for different places, and spread them over the parts.

${UNTRUSTED}`;

type Place = { type: WrittenType; component: number; focus: string; spots: { file: number; line: number }[] };

async function choose(body: Json) {
  const { listed } = readListing(body.files);
  const count = listed.length;
  const want = body.want;
  if (!whole(want) || want < 1 || want > 5 || !Array.isArray(body.components) || !body.components.length || body.components.length > 12) return null;
  const home = new Map<number, number>();
  const parts = body.components.map((c: unknown, i) => {
    if (!isObject(c) || !Array.isArray(c.files)) throw new Error("invalid input");
    const files = c.files.filter((n): n is number => whole(n) && n >= 0 && n < count);
    for (const n of files) home.set(n, i);
    return `Part ${i + 1}: ${text(c.name, 200, 1)}. ${text(c.purpose, 300)} Files: ${files.map((n) => n + 1).join(", ")}`;
  });
  const calls = (Array.isArray(body.calls) ? body.calls : [])
    .slice(0, 240)
    .filter((c): c is number[] => Array.isArray(c) && c.length === 4 && c.every((n) => whole(n) && n >= 0) && c[0] < count && c[2] < count);
  const wrap = fence();

  const answer = await askModel<{ places: Place[] }>({
    name: "repo-choose",
    timeouts: TIMEOUTS,
    instructions: CHOOSE,
    input: [
      wrap("parts", parts.join("\n")),
      wrap("files", listed.join("\n")),
      `Calls between functions, each as file:line -> file:line, by the lines where the functions start:\n${calls.map(([a, b, c, d]) => `${a + 1}:${b} -> ${c + 1}:${d}`).join("\n") || "none found"}`,
      `Choose ${MAX_PLACES} places.`, // one to spare
    ].join("\n\n"),
    properties: {
      places: {
        type: "array",
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: WRITTEN },
            component: { type: "integer" },
            focus: { type: "string" },
            spots: {
              type: "array",
              items: { type: "object", properties: { file: { type: "integer" }, line: { type: "integer" } }, required: ["file", "line"], additionalProperties: false },
            },
          },
          required: ["type", "component", "focus", "spots"],
          additionalProperties: false,
        },
      },
    },
    validate: ({ places }, last) => {
      if (!Array.isArray(places)) return { problem: "wrong shape" };
      const kept: Place[] = [];
      for (const p of places) {
        if (!isObject(p) || !isType(p.type) || typeof p.focus !== "string" || !Array.isArray(p.spots)) return { problem: "wrong shape" };
        let spots = p.spots
          .filter((s): s is { file: number; line: number } => isObject(s) && whole(s.file) && whole(s.line) && s.line > 0 && home.has(s.file - 1))
          .map((s) => ({ file: s.file - 1, line: s.line }))
          .filter((s, i, all) => all.findIndex((o) => o.file === s.file && o.line === s.line) === i)
          .slice(0, SPOTS[p.type][1]);
        if (isCalled(p.type)) {
          // Only functions that really call, or are called by, another one of them.
          const is = (s: { file: number; line: number }, file: number, line: number) => s.file === file && s.line === line;
          const all = spots;
          spots = all.filter((s) => all.some((o) => o !== s && calls.some(([a, b, c, d]) => (is(s, a, b) && is(o, c, d)) || (is(o, a, b) && is(s, c, d)))));
        }
        if (spots.length < SPOTS[p.type][0]) continue;
        // The files decide which part a place belongs to, not the model.
        const homes = spots.map((s) => home.get(s.file)!);
        const component = homes.reduce((best, h) => (homes.filter((x) => x === h).length > homes.filter((x) => x === best).length ? h : best));
        if (kept.length < MAX_PLACES) kept.push({ type: p.type, component, focus: p.focus.slice(0, 300), spots });
      }
      if (!kept.length || (!last && kept.length < want - 1)) return { problem: "too few usable places" };
      return { value: { places: kept } };
    },
  });
  return answer?.value ?? null;
}

// ---------- step 2: write the questions ----------

const WRITE = `You are the examiner in a technical oral exam for a developer who says they wrote this repository. For each numbered place, write one question, using only the code shown there. If a place is a thin wrapper, only types, or can't support a good question from the code shown, leave it out: a missing question is better than a weak one. Each code line starts with its line number and a bar; neither is part of the code.

A good question is one a senior engineer would ask in a code review. It is about cause and effect: what happens, when, and what depends on it. It can only be answered by someone who can run this code in their head. Before you write one, work out the answer from the code, step by step, and check it against every branch that could apply. If the code shown doesn't settle the answer, ask something it does settle. Use "working" for this: at most 80 words of notes, tracing one ordinary case and one edge case. The student never sees it.
- Each place stands alone. Ask only about behaviour whose code is shown in that same place. A function that is merely called there is unknown to you and to the student, even if another place shows it.
- Name the functions, parameters or variables you mean, exactly as in the code, in backticks. Give the concrete input, state or failure you ask about.
- Use precise technical words. Don't soften them into everyday language, and don't explain what the code does before asking.
- Never ask for names, versions, counts, line numbers, definitions, or anything a reader could answer by copying one line or a comment. Never ask about the wording of messages. Never hint at the answer.
- At most 55 words. Ask one thing. A second clause may only ask for the reason. Don't mention "places", "excerpts" or these instructions.

By type:
"trace": give one concrete input, state or failure at the first function, and ask what the last one ends up doing with it and why. The answer must depend on what happens in at least two of the functions shown. Choose a case where a quick reader would go wrong: an empty or missing value, a second call, an exception on the way, a branch that is easy to overlook. Don't describe the route in the question.
"impact": state one plausible change in what the first function returns, raises or guarantees, and ask which caller behaviour goes wrong and how it would show. The answer must name what the caller does with the value and the visible result of that, all of it in the code shown. Don't stop at a wrong variable: if the code shown doesn't say what the wrong value causes, choose another change or leave the place out. Choose a change that doesn't simply crash at once.
"design": ask about one architectural decision that this code shows: why this responsibility, state or check sits here rather than in a named alternative place, or why the work is split between these functions. The answer must name what would concretely go wrong or get harder with the alternative, as this code shows. Never ask about history or taste, or for general virtues such as readability or reuse.
"why": ask about one decision inside the function: why it does this rather than a simpler alternative that you name. If a visible comment already gives the reason, choose a different decision or ask for the consequence the comment leaves out. The answer must name a concrete situation and what would visibly go wrong in it, such as a lost value, a wrong result, a leak or a hang. If all you can say is that the alternative would be different or unnecessary, the decision is too thin: choose another one, or leave the place out.
"change": make a realistic slip in exactly one line, the kind a tired developer types and a reviewer misses: a wrong boundary, a missing or inverted condition, the wrong variable, a dropped fallback, a skipped step. Change or drop something that is there; never add an operation no one would write by accident. In "edit" give the line number and the complete new line. The code must still parse. The slip must change behaviour in a situation that can really happen, without crashing on every call. It must change what happens when the program runs, not only what a type checker says. The slip must take reasoning to find: never swap one obvious constant, name or return value for another that a reader can spot without following the logic. Don't touch comments, messages, names or types. Don't touch a line that a visible comment explains, because the comment would give it away. In "working", trace the ordinary case through the edited line as well as the edge case: the most common effect is the one that matters. Check that no other line shown makes your edit harmless. The student sees the edited code and must find the slip and its effect, so set "question" to "".

For every question:
"answer": what the code really does and why it matters, in at most 60 words, as statements, never as a question. For "trace" and "impact", say what each function contributes. For "change", say what goes wrong in the ordinary case first, if it is affected, and then in the edge case. Only include what the question asks about.
"evidence": 1 to 3 quotes that together settle the answer, the most important first. Each is 1 to 5 consecutive lines, with none skipped or shortened: "excerpt", "startLine", "endLine", and "quote" copied character for character from the original code, without line numbers. For "trace" and "impact", quote at least two different excerpts. For "change", the first quote must include the line you edit, unedited.
Quotes are checked by a program, and a question whose quote isn't in the code is thrown away.
Set "edit" to null unless the type is "change".

${UNTRUSTED}`;

type Written = {
  place: number;
  question: string;
  answer: string;
  evidence: Evidence[];
  edit?: { line: number; replacement: string };
};

const TRIVIA = /\bhow many\b|\b(which|what) (line|version)\b|\bwhat is the name\b|\bnamed?\s*\?|\bline \d+/i;
/** An answer that admits the code shown doesn't settle it. */
const UNSETTLED = /\bexcerpt|\b(shown|visible|given|provided) code\b|\bcode shown\b|\b(does not|doesn't|isn't|is not|cannot|can't|not) (be )?(show|shown|visible|clear|establish\w*|determine\w*|known|confirm\w*)\b|\?\s*$|\btype[- ]check/i;
/** A technical question names something that is really in the code. */
const namesCode = (question: string, codes: Code[]) => {
  const all = codes.flatMap((c) => c.lines).join("\n");
  return [...question.matchAll(/`([^`]+)`/g)].some((m) => {
    const word = /[A-Za-z_$][\w$]{2,}/.exec(m[1].split(".").at(-1)!)?.[0];
    return word !== undefined && all.includes(word);
  });
};

async function write(body: Json) {
  const repo = text(body.repo, 200, 1);
  const summary = text(body.summary, 400);
  if (!Array.isArray(body.places) || !body.places.length || body.places.length > MAX_PLACES) return null;
  const places = body.places.map((p: unknown) => {
    if (!isObject(p) || !isType(p.type) || !Array.isArray(p.excerpts) || !p.excerpts.length || p.excerpts.length > 4) throw new Error("invalid input");
    const codes = p.excerpts.map((e: unknown): Code => {
      if (!isObject(e) || !whole(e.start) || e.start < 1) throw new Error("invalid input");
      const lines = text(e.code, 20_000, 1).split("\n");
      if (lines.length > MAX_EXCERPT) throw new Error("invalid input");
      return { file: text(e.file, 400, 1), start: e.start, lines };
    });
    return { type: p.type, component: text(p.component, 100), focus: text(p.focus, 300), codes };
  });
  const need = whole(body.need) ? Math.min(Math.max(body.need, 1), places.length) : places.length;
  const wrap = fence();
  const show = (indexes: number[]) =>
    [
      wrap("repository", `${repo}\n${summary}`),
      ...indexes.map((i) => {
        const p = places[i];
        const code = p.codes.map((c, n) => `Excerpt ${n + 1}: ${c.file}\n${c.lines.map((l, k) => `${c.start + k}| ${l}`).join("\n")}`).join("\n\n");
        return `Place ${i + 1}. Type: ${p.type}.\n${wrap("focus", `${p.component}: ${p.focus}`)}\n${wrap("code", code)}`;
      }),
      `Write one question for each of these places: ${indexes.map((i) => i + 1).join(", ")}.`,
    ].join("\n\n");

  // Questions that pass are kept across both models; the second one only fills the gaps.
  const passed = new Map<number, Written>();
  const reasons = new Map<number, string>();
  const missing = () => places.map((_, i) => i).filter((i) => !passed.has(i));

  /** The question, or a fixed phrase saying why it was dropped. */
  const check = (q: Json): Written | string => {
    const place = whole(q.place) ? q.place - 1 : -1;
    const p = places[place];
    if (!p || passed.has(place) || typeof q.question !== "string" || typeof q.answer !== "string" || !Array.isArray(q.evidence) || !q.evidence.length) return "wrong shape";
    const find = (e: Json, line: unknown) => {
      if (typeof e.quote !== "string") return null;
      // The quote decides. If only the excerpt's number is wrong, the quote is still real.
      const claimed = whole(e.excerpt) ? p.codes[e.excerpt - 1] : undefined;
      for (const code of [...(claimed ? [claimed] : []), ...p.codes.filter((c) => c !== claimed)]) {
        const found = locate(code.lines, e.quote, (whole(line) ? line : code.start) - code.start + 1);
        if (found && found.end - found.start < 12) return { file: code.file, quote: found.quote, start: found.start + code.start - 1, end: found.end + code.start - 1, excerpt: p.codes.indexOf(code) };
      }
      return null;
    };
    const evidence: Evidence[] = [];
    const quoted = new Set<number>();
    for (const e of q.evidence.slice(0, 3)) {
      const found = isObject(e) ? find(e, e.startLine) : null;
      // Only quotes that are really there are kept. The first one settles the answer, so it must be.
      if (!found && !evidence.length) return "quote not in the code";
      if (!found) continue;
      const { excerpt, ...rest } = found;
      evidence.push(rest);
      quoted.add(excerpt);
    }
    const question = q.question.trim();
    const answer = q.answer.trim();
    if (!answer || answer.length > 600) return "wrong shape";
    if (UNSETTLED.test(answer)) return "the code doesn't settle the answer";
    if (p.type !== "change" && (question.length < 20 || question.length > 550 || TRIVIA.test(question))) return "trivia or bad length";
    if (p.type !== "change" && !namesCode(question, p.codes)) return "names nothing in the code";
    if (isCalled(p.type) && quoted.size < 2) return "quotes only one function";

    if (p.type === "change") {
      if (!isObject(q.edit) || !whole(q.edit.line) || typeof q.edit.replacement !== "string") return "wrong shape";
      const { line, replacement } = q.edit;
      const [code] = p.codes;
      if (line < evidence[0].start || line > evidence[0].end || !makeEdit(code, line, replacement)) return "edit is not one real line";
      return { place, question, answer, evidence, edit: { line, replacement } };
    }
    return { place, question, answer, evidence };
  };

  const item = (properties: Json) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
  await askModel<true>({
    name: "repo-write",
    timeouts: TIMEOUTS,
    maxTokens: 12_000,
    instructions: WRITE,
    input: show(places.map((_, i) => i)),
    retryInput: () =>
      [show(missing()), ...missing().filter((i) => reasons.has(i)).map((i) => `An earlier attempt at place ${i + 1} was thrown away: ${reasons.get(i)}.`)].join("\n"),
    properties: {
      questions: {
        type: "array",
        items: item({
          place: { type: "integer" },
          working: { type: "string" },
          evidence: { type: "array", items: item({ excerpt: { type: "integer" }, startLine: { type: "integer" }, endLine: { type: "integer" }, quote: { type: "string" } }) },
          answer: { type: "string" },
          question: { type: "string" },
          edit: { type: ["object", "null"], properties: { line: { type: "integer" }, replacement: { type: "string" } }, required: ["line", "replacement"], additionalProperties: false },
        }),
      },
    },
    validate: ({ questions }) => {
      if (!Array.isArray(questions)) return { problem: "wrong shape" };
      for (const q of questions) {
        const good = isObject(q) ? check(q) : "wrong shape";
        if (typeof good !== "string") passed.set(good.place, good);
        else {
          if (isObject(q) && whole(q.place)) reasons.set(q.place - 1, good);
          console.warn(`AI question dropped: type=${isObject(q) && whole(q.place) ? (places[q.place - 1]?.type ?? "unknown") : "unknown"} reason="${good}"`);
        }
      }
      // A spare makes up for a dropped question.
      return passed.size < need ? { problem: "questions failed the evidence check" } : { value: true };
    },
  });
  // Fewer questions are fine; unverified ones are not.
  return passed.size ? { questions: [...passed.values()].sort((a, b) => a.place - b.place) } : null;
}

export const POST = route(async (body) => (body.step === "choose" ? choose(body) : body.step === "write" ? write(body) : null), MAX_MAP_CHARS + 40_000);
