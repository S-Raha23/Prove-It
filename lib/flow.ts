// How a repo connects, in plain code: where it starts, which function calls which,
// and a drawing that shows the important files without clutter. No AI and no browser here.
import {
  MAX_FILE_BYTES, dirName, baseName, hasImportGraph, isSide, isTest, languageOf, maskBraces, maskPython, pythonModule, rankComponents, scriptFile, componentLinks, joinPath, skipReason,
  type Component, type Edge, type Outline, type TreeFile,
} from "./repo.ts";

// ---------- entry points ----------

/** `file` is an index into the outlines. `why` is what makes it a way in. */
export type Entry = { file: number; why: string };

const MAX_ENTRIES = 12;

/** The source file behind a path in package.json, which often names a built file. */
function sourceOf(dir: string, target: string, all: Set<string>): string | null {
  const clean = target.replace(/^\.\//, "");
  const direct = scriptFile(joinPath(dir, clean), all);
  if (direct) return direct;
  const base = clean.replace(/^(dist|build|lib|out|distribution|output|es|esm|cjs|umd)\/(?:(?:es|esm|cjs|umd|src)\/)?/, "").replace(/(\.d)?\.[mc]?[jt]sx?$/, "");
  for (const root of ["src", "source", "lib", ""]) {
    const found = scriptFile(joinPath(dir, root ? `${root}/${base}` : base), all);
    if (found) return found;
  }
  return null;
}

function fromPackageJson(path: string, content: string, all: Set<string>): [string, string][] {
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(content) as Record<string, unknown>;
  } catch {
    return [];
  }
  const dir = dirName(path);
  const found: [string, string][] = [];
  const add = (target: unknown, why: string) => {
    if (typeof target !== "string" || target.includes("*") || !/(^|\/)[\w.-]+$/.test(target) || /\.(json|css|d\.[mc]?ts)$/.test(target)) return;
    const file = sourceOf(dir, target, all);
    if (file) found.push([file, why]);
  };
  if (typeof json.bin === "string") add(json.bin, "command");
  else if (json.bin && typeof json.bin === "object") for (const [name, target] of Object.entries(json.bin)) add(target, `command: ${name}`);
  const walk = (value: unknown, depth = 0) => {
    if (typeof value === "string") add(value, "package entry");
    else if (value && typeof value === "object" && depth < 4) for (const inner of Object.values(value)) walk(inner, depth + 1);
  };
  for (const key of ["main", "module", "exports"]) walk(json[key]);
  // What npm uses when a package names nothing.
  if (!json.main && !json.exports && !json.module && json.name) add("index.js", "package entry");
  const scripts = (json.scripts ?? {}) as Record<string, unknown>;
  for (const name of ["start", "dev"]) {
    const file = typeof scripts[name] === "string" ? /[\w./-]+\.[mc]?[jt]sx?\b/.exec(scripts[name])?.[0] : undefined;
    if (file && !/config/.test(file)) add(file, `npm ${name}`);
  }
  return found;
}

/** Commands declared in pyproject.toml or setup.cfg, such as `flask = "flask.cli:main"`. */
function fromPythonManifest(path: string, content: string, all: Set<string>): [string, string][] {
  const found: [string, string][] = [];
  const sections = path.endsWith(".toml") ? /^\[(?:project\.(?:gui-)?scripts|tool\.poetry\.scripts)\][^\n]*\n((?:(?!\[)[^\n]*\n?)*)/gm : /^console_scripts\s*=[^\n]*\n((?:[ \t]+[^\n]*\n?)*)/gm;
  for (const section of content.matchAll(sections))
    for (const m of section[1].matchAll(/^\s*["']?([\w.-]+)["']?\s*=\s*["']?([\w.]+):\w/gm)) {
      const file = ["src", "", "lib"].map((root) => pythonModule([dirName(path), root].filter(Boolean).join("/"), m[2].split("."), all)).find(Boolean);
      if (file) found.push([file, `command: ${m[1]}`]);
    }
  return found;
}

/** What in the code itself says a program starts here. */
function fromCode(path: string, source: string, language: string): string | null {
  if (/(^|\/)(app|pages|src\/app)\/(.*\/)?(page|route)\.[jt]sx?$/.test(path)) return "route";
  if (language === "Python") {
    const { code } = maskPython(source);
    if (baseName(path) === "__main__.py") return "python -m";
    if (/^\w+(?::[^=\n]+)?\s*=\s*(?:\w+\.)?(FastAPI|Flask|Starlette|Sanic)\(/m.test(code)) return "creates the web app";
    if (baseName(path) === "manage.py") return "Django commands";
    if (baseName(path) === "urls.py") return "URL routes";
    if (/^if\s+__name__\s*==\s*["']__main__["']/m.test(code)) return "runs as a script";
    return null;
  }
  const { code } = maskBraces(source);
  if (language === "JavaScript" || language === "TypeScript") {
    if (/\b(createRoot|hydrateRoot|ReactDOM\.render)\s*\(/.test(code)) return "mounts the app";
    if (/\.listen\s*\(/.test(code) && /\b(express|fastify|koa|hono|createServer|https?)\b/i.test(code)) return "starts a server";
    return null;
  }
  const main = { Go: /^func main\(\)/m, Rust: /^\s*(?:pub\s+)?(?:async\s+)?fn main\(/m, Java: /\bstatic\s+void\s+main\s*\(/, Kotlin: /^fun main\(/m, "C#": /\bstatic\s+(?:async\s+)?(?:void|int|Task)\s+Main\s*\(/, C: /^int\s+main\s*\(/m, "C++": /^int\s+main\s*\(/m }[language];
  return main?.test(code) ? "main function" : null;
}

type Scanned = { outlines: Outline[]; edges: Edge[]; sources: Map<string, string>; manifests: Map<string, string>; all: Set<string> };

export function findEntries({ outlines, edges, sources, manifests, all }: Scanned): Entry[] {
  const index = new Map(outlines.map((o, i) => [o.path, i]));
  const entries: Entry[] = [];
  const add = (path: string, why: string) => {
    const file = index.get(path);
    if (file !== undefined && !isSide(path) && !entries.some((e) => e.file === file)) entries.push({ file, why });
  };
  for (const [path, content] of manifests)
    for (const [file, why] of path.endsWith("package.json") ? fromPackageJson(path, content, all) : fromPythonManifest(path, content, all)) add(file, why);
  // A Python package is used by importing it, so its own __init__ is the way in.
  for (const { path } of outlines)
    if (baseName(path) === "__init__.py" && dirName(path) && !all.has(`${dirName(dirName(path))}/__init__.py`) && !all.has("__init__.py") && edges.some((e) => e.from === index.get(path))) add(path, "public API");
  const starts = outlines.map((o) => [o.path, fromCode(o.path, sources.get(o.path) ?? "", o.language)] as const).filter((s): s is readonly [string, string] => s[1] !== null);
  const minor = (why: string) => Number(why === "route") + 2 * Number(why === "runs as a script");
  for (const [path, why] of [...starts].sort((a, b) => minor(a[1]) - minor(b[1]))) add(path, why);
  if (!entries.length) {
    const used = new Set(edges.filter((e) => !isSide(outlines[e.from].path)).map((e) => e.to));
    const uses = (i: number) => edges.filter((e) => e.from === i).length;
    outlines
      .map((o, i) => ({ path: o.path, i }))
      .filter(({ path, i }) => !used.has(i) && uses(i) > 0 && !isSide(path))
      .sort((a, b) => uses(b.i) - uses(a.i))
      .slice(0, 3)
      .forEach(({ path }) => add(path, "nothing imports it"));
  }
  return entries.slice(0, MAX_ENTRIES);
}

// ---------- files that matter but weren't read ----------

export type Unread = { path: string; why: string; /** Indexes of the outlines that import it. */ importers: number[] };

export function findUnread(files: TreeFile[], outlines: Outline[], targets: string[][]): Unread[] {
  const known = new Set(outlines.map((o) => o.path));
  return files
    .filter((f) => {
      const language = languageOf(f.path);
      return language && language !== "CSS" && !known.has(f.path) && !isSide(f.path) && [null, "over 100 KB"].includes(skipReason(f));
    })
    .map((f) => ({ path: f.path, why: f.size > MAX_FILE_BYTES ? "over 100 KB" : "not read", importers: targets.flatMap((t, i) => (t.includes(f.path) ? [i] : [])) }))
    .filter((u) => u.importers.some((i) => !isSide(outlines[i].path)) || u.why === "over 100 KB")
    .sort((a, b) => b.importers.length - a.importers.length)
    .slice(0, 4);
}

// ---------- which function calls which ----------

/** Files are indexes into the outlines; lines are where each function starts. */
export type Call = { from: number; fromLine: number; to: number; toLine: number };

const MAX_CALLS = 220;
const COMMON_METHOD = /^(constructor|__\w+__|get|set|add|run|push|pop|map|call|apply|close|open|read|write|send|next|update|delete|remove|clear|start|stop|parse|format|convert|toString|copy|keys|values|items|join|split|append|extend)$/;

/** Calls matched by name, along real imports or inside one file. A method of another file needs a name that is hard to confuse. */
export function findCalls(outlines: Outline[], sources: Record<string, string>, edges: Edge[]): Call[] {
  const bare = new Map<number, string[]>();
  const rows = (i: number) => {
    const { path, language } = outlines[i];
    if (!bare.has(i)) bare.set(i, (language === "Python" ? maskPython(sources[path] ?? "") : maskBraces(sources[path] ?? "")).bare.split("\n"));
    return bare.get(i)!;
  };
  const found: Call[] = [];
  const inside: Edge[] = outlines.map((_, i) => ({ from: i, to: i }));
  for (const { from, to, types } of [...edges, ...inside]) {
    if (types || isSide(outlines[from].path) || isSide(outlines[to].path)) continue;
    const callers = outlines[from].items.filter((i) => i.kind === "function" || i.kind === "class");
    const own = new Set(callers.map((i) => i.name.split(".").at(-1)));
    for (const item of outlines[to].items) {
      if (item.kind !== "function" && item.kind !== "class") continue;
      const name = item.name.split(".").at(-1)!;
      const method = item.name.includes(".");
      const here = from === to;
      if (!/^#?[\w$]+$/.test(name) || (!here && (own.has(name) || (method && (name.length < 6 || COMMON_METHOD.test(name)))))) continue;
      const called = new RegExp(`${method ? (here ? "\\b(?:this|self|cls)\\." : "\\.") : "(?<![\\w$.])"}${name.replace(/\$/g, "\\$")}\\s*(?:<[^()]*>)?\\(`);
      const callsFrom = new Set<number>();
      rows(from).forEach((row, i) => {
        if (!called.test(row)) return;
        const caller = callers.filter((c) => c.line <= i + 1).at(-1);
        if (caller && !(here && (caller.line === item.line || caller.kind === "class"))) callsFrom.add(caller.line);
      });
      for (const fromLine of callsFrom) found.push({ from, fromLine, to, toLine: item.line });
    }
  }
  // Spread over the files, so one busy file can't use up the list.
  const seen = new Map<string, number>();
  const turn = found.map((c) => {
    const key = `${c.from}>${c.to}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return seen.get(key)!;
  });
  return found.map((c, i) => ({ c, t: turn[i] })).sort((a, b) => a.t - b.t).slice(0, MAX_CALLS).map(({ c }) => c);
}

// ---------- tracing ----------

/** Every file reached from one by following imports: forwards, or back to what depends on it. */
export function reach(start: number, edges: { from: number; to: number }[], back = false): Set<number> {
  const seen = new Set([start]);
  const queue = [start];
  for (let at = queue.shift(); at !== undefined; at = queue.shift())
    for (const e of edges) {
      const [a, b] = back ? [e.to, e.from] : [e.from, e.to];
      if (a === at && !seen.has(b)) {
        seen.add(b);
        queue.push(b);
      }
    }
  seen.delete(start);
  return seen;
}

// ---------- the drawing ----------

export type FileNode = { id: number; path: string; name: string; note: string; users: number; entry: boolean; unread: boolean; x: number; y: number; w: number; column: number };
export type Frame = { id: string; title: string[]; part: Component | null; x: number; y: number; w: number; h: number; headH: number; files: number[]; /** Files left out of the drawing. */ more: number[]; column: number };
export type Line = { from: number; to: number; d: string };
export type Drawing = { frames: Frame[]; nodes: Map<number, FileNode>; tree: Line[]; draw: (edges: Edge[]) => Line[]; width: number; height: number; stacked: boolean };

type Input = { components: Component[]; outlines: Outline[]; edges: Edge[]; entries: Entry[]; unread: Unread[] };
type View = { width: number; /** Files that must be drawn. */ must?: string[]; /** A smaller picture beside a question. */ compact?: boolean; /** Leaves room for a status under each title. */ status?: boolean };

export const NODE_H = 40;
const NODE_GAP = 6;
const PAD = 9;
const FRAME_GAP = 24;
const GAP_X = 54;
const MIN_W = 172;
const MORE_H = 24;
const EDGE = 4;
const STACK_BELOW = 560;
const MAX_SHOWN = 26;

export const ENTRY_FRAME = "entries";
export const UNREAD_FRAME = "unread";

/** Ids: an outline's index, then the unread files after them. */
export const unreadEdges = ({ outlines, unread }: Pick<Input, "outlines" | "unread">): Edge[] =>
  unread.flatMap((u, i) => u.importers.map((from) => ({ from, to: outlines.length + i })));

/** Tests, examples and tooling, which are counted instead of drawn. */
export function leftOut(outlines: Outline[]): { hidden: Set<number>; tests: number; others: number } {
  const side = outlines.flatMap((o, i) => (isSide(o.path) ? [i] : []));
  // A repo that is all examples still deserves a map.
  if (outlines.length - side.length < 3) return { hidden: new Set(), tests: 0, others: 0 };
  const tests = side.filter((i) => isTest(outlines[i].path)).length;
  return { hidden: new Set(side), tests, others: side.length - tests };
}

function shortNames(paths: string[]): string[] {
  const vague = /^(index|__init__|mod|main|page|route|layout|types|utils)\.\w+$/;
  return paths.map((path) => {
    const name = baseName(path);
    const twin = paths.some((p) => p !== path && baseName(p) === name);
    return (twin || vague.test(name)) && dirName(path) ? `${baseName(dirName(path))}/${name}` : name;
  });
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text);

function wrapTitle(text: string, max: number): string[] {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const last = lines.length - 1;
    if (!lines[last] || lines[last].length + word.length + 1 <= max) lines[last] = lines[last] ? `${lines[last]} ${word}` : word;
    else lines.push(word);
  }
  return (lines.length > 2 ? [lines[0], cut(`${lines[1]} ${lines[2]}`, max)] : lines).map((l) => cut(l, max));
}

/** Splits a list into `k` runs so that the tallest is as short as possible. */
function balance(heights: number[], k: number): number[] {
  const n = heights.length;
  const best = Array.from({ length: k + 1 }, () => Array<number>(n + 1).fill(Infinity));
  const from = Array.from({ length: k + 1 }, () => Array<number>(n + 1).fill(0));
  best[0][0] = 0;
  for (let c = 1; c <= k; c++)
    for (let end = 1; end <= n; end++)
      for (let start = c - 1; start < end; start++) {
        const tall = Math.max(best[c - 1][start], heights.slice(start, end).reduce((a, b) => a + b, 0));
        if (tall < best[c][end]) [best[c][end], from[c][end]] = [tall, start];
      }
  const column = Array<number>(n).fill(0);
  for (let c = k, end = n; c > 0; end = from[c][end], c--) for (let i = from[c][end]; i < end; i++) column[i] = c - 1;
  return column;
}

export function drawMap({ components, outlines, edges, entries, unread }: Input, { width, must = [], compact = false, status = false }: View): Drawing {
  const { hidden } = leftOut(outlines);
  const every = [...edges, ...unreadEdges({ outlines, unread })];
  const paths = [...outlines.map((o) => o.path), ...unread.map((u) => u.path)];
  const names = shortNames(paths);
  const users = paths.map((_, i) => every.filter((e) => e.to === i && !hidden.has(e.from)).length);
  const wanted = new Set(must.map((p) => paths.indexOf(p)));
  // Files whose behaviour others rely on, and files with a lot of logic, before ones that only hold types.
  const relied = paths.map((_, i) => every.filter((e) => e.to === i && !hidden.has(e.from) && !e.types).length);
  const logic = (i: number) => outlines[i]?.items.filter((x) => x.kind === "function" || x.kind === "class").length ?? 0;
  const weight = (i: number) => (wanted.has(i) ? 1_000 : 0) + relied[i] * 2 + users[i] + Math.min(logic(i), 30) / 2;
  const stacked = width < STACK_BELOW && !compact ? true : width < 380;
  const gapX = compact ? 40 : GAP_X;
  const columns = stacked ? 1 : Math.max(2, Math.min(5, Math.floor((width - 2 * EDGE - 22 + gapX) / (MIN_W + gapX))));
  const w = stacked ? width - 2 * EDGE : Math.min(280, Math.floor((width - 2 * EDGE - 22 - (columns - 1) * gapX) / columns));
  const titleChars = Math.floor((w - 2 * PAD) / 7.6);

  // Which files are in which frame.
  const ways = entries.filter((e) => !hidden.has(e.file));
  const shownWays = [...ways].sort((a, b) => Number(wanted.has(b.file)) - Number(wanted.has(a.file))).slice(0, compact ? 3 : 5);
  const isWay = new Set(shownWays.map((e) => e.file));
  const index = new Map(outlines.map((o, i) => [o.path, i]));
  const placed = new Set(components.flatMap((c) => c.files));
  const groups = components.map((part) => ({ id: part.id, title: part.name, part: part as Component | null, all: part.files.map((f) => index.get(f)!).filter((i) => i !== undefined && !hidden.has(i) && !isWay.has(i)) }));
  const loose = outlines.flatMap((o, i) => (!placed.has(o.path) && !hidden.has(i) && !isWay.has(i) ? [i] : []));
  if (loose.length) groups.push({ id: "loose", title: "Not placed", part: null, all: loose });
  const full = groups.filter((g) => g.all.length);
  const links = componentLinks(full.filter((g) => g.part).map((g) => ({ ...g.part!, files: g.all.map((i) => outlines[i].path) })), outlines, edges);
  const { order, rank } = rankComponents(full.map((g) => ({ id: g.id, name: g.title, purpose: "", files: [] })), links);
  const at = new Map(order.map((id, i) => [id, i]));
  full.sort((a, b) => rank.get(a.id)! - rank.get(b.id)! || at.get(a.id)! - at.get(b.id)!);
  if (unread.length) full.push({ id: UNREAD_FRAME, title: "Not read", part: null, all: unread.map((_, i) => outlines.length + i) });
  const each = compact ? 3 : Math.max(3, Math.min(6, Math.floor(MAX_SHOWN / Math.max(1, full.length))));

  const frame = (id: string, title: string, part: Component | null, all: number[], limit: number): Frame => {
    const sorted = [...all].sort((a, b) => weight(b) - weight(a) || a - b);
    const keep = Math.max(limit, sorted.filter((i) => wanted.has(i)).length);
    // One file more takes no more room than saying "+1 more".
    const files = sorted.length === keep + 1 ? sorted : sorted.slice(0, keep);
    const lines = wrapTitle(title, titleChars);
    const headH = lines.length * 17 + 9 + (status && part ? 19 : 0);
    const more = sorted.slice(files.length);
    return { id, title: lines, part, x: 0, y: 0, w, headH, h: headH + files.length * (NODE_H + NODE_GAP) - NODE_GAP + PAD + (more.length ? MORE_H : 0), files, more, column: 0 };
  };
  const first = shownWays.length ? { ...frame(ENTRY_FRAME, "Entry points", null, shownWays.map((e) => e.file), 9), more: ways.slice(shownWays.length).map((e) => e.file) } : null;
  if (first) {
    first.files = shownWays.map((e) => e.file);
    if (first.more.length) first.h += MORE_H;
  }
  const body = full.map((g) => frame(g.id, g.title, g.part, g.all, each));

  // Users left, what they use right, columns of about the same height.
  const lead = first && !stacked ? 1 : 0;
  const k = Math.max(1, Math.min(body.length, columns - lead));
  const column = balance(body.map((f) => f.h + FRAME_GAP), k);
  body.forEach((f, i) => (f.column = stacked ? 0 : column[i] + lead));
  const frames = [...(first ? [first] : []), ...body];
  const tops = new Map<number, number>();
  const nodes = new Map<number, FileNode>();
  for (const f of frames) {
    f.x = EDGE + f.column * (w + gapX);
    f.y = tops.get(f.column) ?? EDGE;
    tops.set(f.column, f.y + f.h + FRAME_GAP);
    f.files.forEach((id, i) => {
      const own = outlines[id];
      const defines = logic(id);
      const why = entries.find((e) => e.file === id)?.why;
      const note = !own ? [w < 200 ? "not read" : unread[id - outlines.length].why, users[id] ? `used by ${users[id]}` : ""].filter(Boolean).join(" · ") : [why ?? (defines ? `${defines} def${defines === 1 ? "" : "s"}` : `${own.lines} lines`), users[id] && !(why && w < 220) ? `used by ${users[id]}` : ""].filter(Boolean).join(" · ");
      nodes.set(id, { id, path: paths[id], name: cut(names[id], Math.floor((w - 2 * PAD - 22) / 7.3)), note: cut(note, Math.floor((w - 2 * PAD - 20) / 6)), users: users[id], entry: isWay.has(id), unread: !own, x: f.x + PAD, y: f.y + f.headH + i * (NODE_H + NODE_GAP), w: w - 2 * PAD, column: f.column });
    });
  }

  const draw = (list: Edge[]) => (stacked ? [] : route(list.filter((e) => nodes.has(e.from) && nodes.has(e.to)), nodes, frames, gapX));
  // The tree: one arrow into each file, from the nearest file to its left that imports it, or else from one above it.
  const tree: Edge[] = [];
  const ahead = (e: Edge) => {
    const [a, b] = [nodes.get(e.from)!, nodes.get(e.to)!];
    return a.column < b.column || (a.column === b.column && a.y < b.y);
  };
  const visible = every.filter((e) => nodes.has(e.from) && nodes.has(e.to) && ahead(e));
  const left = (e: Edge) => Number(nodes.get(e.from)!.column < nodes.get(e.to)!.column);
  for (const node of nodes.values()) {
    const parent = visible.filter((e) => e.to === node.id).sort((a, b) => left(b) - left(a) || nodes.get(b.from)!.column - nodes.get(a.from)!.column || weight(b.from) - weight(a.from))[0];
    if (parent) tree.push(parent);
  }
  for (const way of shownWays)
    if (!tree.some((e) => e.from === way.file)) {
      const strongest = visible.filter((e) => e.from === way.file).sort((a, b) => weight(b.to) - weight(a.to))[0];
      if (strongest) tree.push(strongest);
    }
  return { frames, nodes, tree: draw(tree), draw, width, height: Math.max(0, ...tops.values()) - FRAME_GAP + EDGE, stacked };
}

/** Curves that leave and enter at the sides of files and pass other columns between their frames. */
function route(edges: Edge[], nodes: Map<number, FileNode>, frames: Frame[], gapX: number): Line[] {
  type Side = "left" | "right";
  const sides = (e: Edge): [Side, Side] => {
    const [a, b] = [nodes.get(e.from)!.column, nodes.get(e.to)!.column];
    return a < b ? ["right", "left"] : a > b ? ["left", "right"] : ["right", "right"];
  };
  // Spread the ends along the edge of a file, in the order of where they lead.
  const ends = new Map<string, { edge: Edge; other: number }[]>();
  const key = (e: Edge, end: "from" | "to") => `${e[end]}:${sides(e)[end === "from" ? 0 : 1]}`;
  for (const edge of edges)
    for (const end of ["from", "to"] as const) ends.set(key(edge, end), [...(ends.get(key(edge, end)) ?? []), { edge, other: nodes.get(edge[end === "from" ? "to" : "from"])!.y }]);
  for (const list of ends.values()) list.sort((a, b) => a.other - b.other);
  const port = (e: Edge, end: "from" | "to") => {
    const list = ends.get(key(e, end))!;
    const node = nodes.get(e[end])!;
    const step = Math.min(7, (NODE_H - 10) / list.length);
    return { x: node.x + (sides(e)[end === "from" ? 0 : 1] === "right" ? node.w : 0), y: node.y + NODE_H / 2 + (list.findIndex((x) => x.edge === e) - (list.length - 1) / 2) * step };
  };
  const lanes = new Map<string, number>();
  return edges.map((e) => {
    const [a, b] = [nodes.get(e.from)!, nodes.get(e.to)!];
    const [from, to] = [port(e, "from"), port(e, "to")];
    if (a.column === b.column) {
      const out = from.x + Math.min(gapX - 8, 22 + Math.abs(to.y - from.y) / 14);
      return { ...e, d: `M${from.x} ${from.y}C${out} ${from.y} ${out} ${to.y} ${to.x} ${to.y}` };
    }
    const dir = b.column > a.column ? 1 : -1;
    const points = [from];
    for (let c = a.column + dir; c !== b.column; c += dir) {
      const stack = frames.filter((f) => f.column === c);
      if (!stack.length) continue;
      const aim = from.y + ((to.y - from.y) * (c - a.column)) / (b.column - a.column);
      const gaps = stack.slice(1).map((f) => f.y - FRAME_GAP / 2);
      const bottom = stack[stack.length - 1].y + stack[stack.length - 1].h + 10;
      const gap = [...gaps, bottom].reduce((best, g) => (Math.abs(g - aim) < Math.abs(best - aim) ? g : best));
      // Below a short column there is free space, so go straight through it.
      const free = aim > bottom;
      const lane = lanes.get(`${c}:${gap}`) ?? 0;
      if (!free) lanes.set(`${c}:${gap}`, lane + 1);
      const y = free ? aim : gap + (lane % 2 ? 1 : -1) * Math.min(9, Math.ceil(lane / 2) * 3);
      const [near, far] = dir > 0 ? [stack[0].x, stack[0].x + stack[0].w] : [stack[0].x + stack[0].w, stack[0].x];
      points.push({ x: near, y }, { x: far, y });
    }
    points.push(to);
    let d = `M${from.x} ${from.y}`;
    for (let i = 1; i < points.length; i++) {
      const [p, q] = [points[i - 1], points[i]];
      const mid = (p.x + q.x) / 2;
      d += p.y === q.y ? `H${q.x}` : `C${mid} ${p.y} ${mid} ${q.y} ${q.x} ${q.y}`;
    }
    return { ...e, d };
  });
}

/** True if the arrows can be trusted to exist: some file is in a language whose imports we trace. */
export const isTraced = (outlines: Outline[]) => outlines.some((o) => hasImportGraph(o.language));
