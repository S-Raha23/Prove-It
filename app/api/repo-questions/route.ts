import { UNTRUSTED, askModel, fence, isObject, route, text, type Json } from "@/lib/ai";
import { readListing } from "@/lib/listing";
import { MAX_EXCERPT, locate, makeEdit, stepsInOrder, type Code, type Step } from "@/lib/questions";
import { MAX_MAP_CHARS } from "@/lib/repo";

export const maxDuration = 60;

const TIMEOUTS: [number, number] = [25_000, 30_000]; // inside maxDuration
const AI_TYPES = ["flow", "change", "why"] as const;
type AiType = (typeof AI_TYPES)[number];
const isAiType = (v: unknown): v is AiType => AI_TYPES.includes(v as AiType);
const whole = (v: unknown): v is number => Number.isInteger(v);

// ---------- step 1: choose the places ----------

const CHOOSE = `You are preparing a short oral exam for someone who says they wrote this repository. Choose the places in it most worth asking about. You see its parts, file outlines ("kind name:line") and imports, not the code. The code of the places you choose will be fetched next.

Pick places whose understanding separates the author from someone who only skimmed: the central behaviour, where data is transformed, where a decision is made, where a failure is handled. Avoid tests, examples, config, type-only declarations, constants, re-export files, thin wrappers and boilerplate. Prefer a function whose name suggests real logic over a whole class.

Each place has:
"type":
- "flow": one real feature, as it runs. Give 4 to 6 spots, one per function involved, in the order they run for one request or call, across files where possible. Follow the imports: each spot should plausibly be called from an earlier one. Use at most one flow. Choose functions that run one after another, each finishing or handing over before the next, not a function and its own helper. Leave it out only if no feature passes through several files.
- "change": one function with real logic (conditions, loops, retries, parsing, limits, fallbacks) where a one-line slip would cause a bug worth knowing. One spot.
- "why": one function or class where a design decision is likely to be visible in the code, such as an order of checks, a copy, a cache, a fallback, or work split in two. One spot.
"component": the number of the part it belongs to.
"focus": one short sentence on the understanding it should test.
"spots": each with "file" (its number in the list) and "line" (copied from the outline of that file).

Always look for a flow first: most repositories have one central operation that passes through several files. Then use "change" and "why". Give every place a different part if you can, and never put more than two in one part. Order them from overview to detail.

"hub": which one of the listed hub files matters most to the project, so that its author should know what depends on it. Prefer a file with real behaviour over types, constants or small helpers. Null if none are listed.

${UNTRUSTED}`;

type Place = { type: AiType; component: number; focus: string; spots: { file: number; line: number }[] };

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
  const hubs = (Array.isArray(body.hubs) ? body.hubs : []).filter((n): n is number => whole(n) && n >= 0 && n < count).slice(0, 12);
  const wrap = fence();

  const answer = await askModel<{ places: Place[]; hub: number | null }>({
    name: "repo-choose",
    timeouts: TIMEOUTS,
    instructions: CHOOSE,
    input: [
      wrap("parts", parts.join("\n")),
      wrap("files", listed.join("\n")),
      `Hub files: ${hubs.map((n) => n + 1).join(", ") || "none"}.`,
      `Choose ${want + 1} places.` // one to spare,
    ].join("\n\n"),
    properties: {
      places: {
        type: "array",
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: AI_TYPES },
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
      hub: { type: ["integer", "null"] },
    },
    validate: ({ places, hub }, last) => {
      if (!Array.isArray(places)) return { problem: "wrong shape" };
      const kept: Place[] = [];
      for (const p of places) {
        if (!isObject(p) || !isAiType(p.type) || typeof p.focus !== "string" || !Array.isArray(p.spots)) return { problem: "wrong shape" };
        const spots = p.spots
          .filter((s): s is { file: number; line: number } => isObject(s) && whole(s.file) && whole(s.line) && s.line > 0 && home.has(s.file - 1))
          .map((s) => ({ file: s.file - 1, line: s.line }))
          .slice(0, p.type === "flow" ? 6 : 1);
        if (!spots.length) continue;
        if (p.type === "flow" && (spots.length < 3 || kept.some((k) => k.type === "flow"))) continue;
        // The files decide which part a place belongs to, not the model.
        const homes = spots.map((s) => home.get(s.file)!);
        const component = homes.reduce((best, h) => (homes.filter((x) => x === h).length > homes.filter((x) => x === best).length ? h : best));
        if (kept.filter((k) => k.component === component).length >= Math.max(2, Math.ceil(want / parts.length))) continue;
        if (kept.length <= want) kept.push({ type: p.type, component, focus: p.focus.slice(0, 300), spots });
      }
      if (!kept.length || (!last && kept.length < want)) return { problem: "too few usable places" };
      return { value: { places: kept, hub: whole(hub) && hubs.includes(hub - 1) ? hub - 1 : null } };
    },
  });
  return answer?.value ?? null;
}

// ---------- step 2: write the questions ----------

const WRITE = `You are the examiner in a short oral exam for someone who says they wrote this repository. For each numbered place, write one question, using only the code shown there. If a place is a thin wrapper, only types, or can't support a good question from the code shown, leave it out: a missing question is better than a weak one. Each code line starts with its line number and a bar; neither is part of the code.

A good question can only be answered well by someone who understands how this code behaves. It asks about cause and effect: what happens, when, and what depends on it. Before you write one, work out the answer from the code, step by step. If the code shown doesn't settle the answer, ask something it does settle. Use "working" for this: at most 60 words of notes, tracing one ordinary case and one edge case. The student never sees it.
Never ask for names, versions, counts, line numbers, definitions, or anything a reader could answer by copying one line or a comment. Never ask about the wording of messages. Never hint at the answer in the question.
Write in plain words, at most 45 words, as one question. Name the function or behaviour you mean, so the question makes sense to someone who sees only that place's code. Don't mention "places", "excerpts" or these instructions.

By type:
"why": ask about one real decision visible in the code: why it does this rather than a simpler or more obvious alternative that you name. The code must show the consequence, so that a careful author can explain what would go wrong otherwise. If a visible comment already gives the reason, choose a different decision or ask for the consequence the comment leaves out. The answer must name a concrete situation and what would visibly go wrong in it, such as a lost value, a wrong result or a hang. If all you can say is that the alternative would be different, unnecessary or would not preserve something, the decision is too thin: choose another one, or leave the place out. Never ask about history or taste.
"change": make a realistic slip in exactly one line, the kind that passes review: a wrong boundary, a missing or inverted condition, the wrong variable, a dropped fallback, a skipped step. In "edit" give the line number and the complete new line. The code must still parse. The slip must change behaviour in a situation that can really happen, without crashing on every call. It must change what happens when the program runs, not only what a type checker says. Don't touch comments, messages, names or types. Don't touch a line that a visible comment explains, because the comment would give it away. In "working", trace the ordinary case through the edited line as well as the edge case: the most common effect is the one that matters. Check that no other line shown makes your edit harmless. The student sees the edited code and must find the slip and its effect, so set "question" to "".
"flow": "question" starts with "Put in order what happens when" and names one concrete situation, without describing the steps. In "steps" give exactly 4 real steps in the order they run, from at least two different excerpts, so that it follows the call from one function into another. Each step must have to run before the next one, for the same call, because the next one needs its result or is only reached through it. Each step must be over before the next begins: never list a call together with something that happens inside that call. Each step is something the code actively does, never something that doesn't happen. Skip anything that runs at load time, in parallel, only sometimes, or repeatedly. "text" says what the code does there in plain words, at most 16 words, all different, without hinting at its position (no "first", "then", "finally"). Give each step its excerpt, line and quote.

For every question:
"answer": what the code really does and why it matters, in at most 45 plain words, as statements, never as a question. For "change", say what goes wrong in the ordinary case first, if it is affected, and then in the edge case. Only include what the question asks about. For "flow", say in one sentence what carries the call from start to end.
"evidence": the 1 to 6 consecutive lines that settle the answer: "excerpt", "startLine", "endLine", and "quote" copied character for character from the original code, without line numbers. For "change", it must include the line you edit, unedited. For "flow", use the most important step.
Quotes are checked by a program, and a question whose quote isn't in the code is thrown away.
Set "edit" to null unless the type is "change", and "steps" to [] unless it is "flow".

${UNTRUSTED}`;

type Written = {
  place: number;
  question: string;
  answer: string;
  evidence: { file: string; start: number; end: number; quote: string };
  edit?: { line: number; replacement: string };
  steps?: Step[];
};

const TRIVIA = /\bhow many\b|\b(which|what) (line|version)\b|\bwhat is the name\b|\bnamed?\s*\?|\bline \d+/i;
/** An answer that admits the code shown doesn't settle it. */
const UNSETTLED = /\bexcerpt|\b(does not|doesn't|isn't|is not|not) (show|shown|visible|clear)\b|\?\s*$|\btype[- ]check/i;
const POSITION = /^(first|then|next|finally|lastly|last|afterwards?)\b/i;

async function write(body: Json) {
  const repo = text(body.repo, 200, 1);
  const summary = text(body.summary, 400);
  if (!Array.isArray(body.places) || !body.places.length || body.places.length > 5) return null;
  const places = body.places.map((p: unknown) => {
    if (!isObject(p) || !isAiType(p.type) || !Array.isArray(p.excerpts) || !p.excerpts.length || p.excerpts.length > 6) throw new Error("invalid input");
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
    if (!p || passed.has(place) || typeof q.question !== "string" || typeof q.answer !== "string" || !isObject(q.evidence)) return "wrong shape";
    const find = (e: Json, line: unknown) => {
      const code = whole(e.excerpt) ? p.codes[e.excerpt - 1] : undefined;
      if (!code || typeof e.quote !== "string") return null;
      const found = locate(code.lines, e.quote, (whole(line) ? line : code.start) - code.start + 1);
      return found && found.end - found.start < 8 ? { file: code.file, quote: found.quote, start: found.start + code.start - 1, end: found.end + code.start - 1 } : null;
    };
    const evidence = find(q.evidence, q.evidence.startLine);
    const question = q.question.trim();
    const answer = q.answer.trim();
    if (!evidence) return "quote not in the code";
    if (!answer || answer.length > 500) return "wrong shape";
    if (UNSETTLED.test(answer)) return "the code doesn't settle the answer";
    if (p.type !== "change" && (question.length < 20 || question.length > 450 || TRIVIA.test(question))) return "trivia or bad length";

    if (p.type === "change") {
      if (!isObject(q.edit) || !whole(q.edit.line) || typeof q.edit.replacement !== "string") return "wrong shape";
      const { line, replacement } = q.edit;
      const code = p.codes.find((c) => c.file === evidence.file)!;
      if (line < evidence.start || line > evidence.end || !makeEdit(code, line, replacement)) return "edit is not one real line";
      return { place, question, answer, evidence, edit: { line, replacement } };
    }
    if (p.type === "flow") {
      if (!Array.isArray(q.steps) || q.steps.length !== 4) return "not 4 steps";
      const steps: Step[] = [];
      for (const s of q.steps) {
        if (!isObject(s) || typeof s.text !== "string" || !s.text.trim() || s.text.length > 160 || POSITION.test(s.text.trim())) return "bad step text";
        const at = find(s, s.line);
        if (!at) return "step quote not in the code";
        steps.push({ text: s.text.trim(), evidence: at });
      }
      const used = p.codes.filter((c) => steps.some((s) => s.evidence.file === c.file && s.evidence.start >= c.start && s.evidence.end < c.start + c.lines.length));
      if (used.length < 2) return "steps from only one excerpt";
      if (new Set(steps.map((s) => s.text)).size < 4) return "repeated step";
      if (!stepsInOrder(steps, p.codes)) return "steps against the line order";
      return { place, question, answer, evidence, steps };
    }
    return { place, question, answer, evidence };
  };

  const item = (properties: Json) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
  await askModel<true>({
    name: "repo-write",
    timeouts: TIMEOUTS,
    maxTokens: 8_000,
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
          evidence: item({ excerpt: { type: "integer" }, startLine: { type: "integer" }, endLine: { type: "integer" }, quote: { type: "string" } }),
          answer: { type: "string" },
          question: { type: "string" },
          edit: { type: ["object", "null"], properties: { line: { type: "integer" }, replacement: { type: "string" } }, required: ["line", "replacement"], additionalProperties: false },
          steps: { type: "array", items: item({ excerpt: { type: "integer" }, line: { type: "integer" }, quote: { type: "string" }, text: { type: "string" } }) },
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
      // A spare makes up for a dropped question, unless its type would be lost with it.
      const lost = missing().some((i) => ![...passed.keys()].some((k) => places[k].type === places[i].type));
      return passed.size < need || lost ? { problem: "questions failed the evidence check" } : { value: true };
    },
  });
  // Fewer questions are fine; unverified ones are not.
  return passed.size ? { questions: [...passed.values()].sort((a, b) => a.place - b.place) } : null;
}

export const POST = route(async (body) => (body.step === "choose" ? choose(body) : body.step === "write" ? write(body) : null), MAX_MAP_CHARS + 20_000);
