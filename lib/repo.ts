// Understanding a repo in plain code, without AI: which files to read, an outline of
// each, and which file imports which. Pure functions with no imports, so Node can test them.

export const MAX_FILES = 80;
export const MAX_FILE_BYTES = 100_000;
export const MAX_TOTAL_BYTES = 1_000_000;

export type TreeFile = { path: string; size: number };
export type OutlineItem = { line: number; kind: "function" | "class" | "type" | "value"; name: string; exported: boolean };
export type Outline = { path: string; language: string; lines: number; items: OutlineItem[] };
export type Component = { id: string; name: string; purpose: string; files: string[] };
/** Indexes into the list of outlines: `from` imports `to`. */
export type Edge = { from: number; to: number; /** Imports only types, so a change in behaviour can't travel along it. */ types?: true };

const LANGUAGES: Record<string, string> = {
  js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  ts: "TypeScript", tsx: "TypeScript", mts: "TypeScript", cts: "TypeScript",
  py: "Python", go: "Go", rs: "Rust", java: "Java", kt: "Kotlin", kts: "Kotlin", scala: "Scala", swift: "Swift",
  cs: "C#", c: "C", h: "C", cc: "C++", cpp: "C++", cxx: "C++", hpp: "C++", rb: "Ruby", php: "PHP", dart: "Dart",
  ex: "Elixir", exs: "Elixir", lua: "Lua", vue: "Vue", svelte: "Svelte", css: "CSS", scss: "CSS", sass: "CSS", less: "CSS",
};
const GRAPH_LANGUAGES = new Set(["JavaScript", "TypeScript", "Python"]);

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const dirName = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
export const languageOf = (path: string): string | undefined => {
  const name = baseName(path);
  return name.includes(".") ? LANGUAGES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] : undefined;
};
export const hasImportGraph = (language: string) => GRAPH_LANGUAGES.has(language);

// ---------- which files ----------

const SKIP_DIR = /^(node_modules|bower_components|jspm_packages|vendor|third[_-]party|site-packages|\.?venv|virtualenv|__pycache__|dist|\.next|\.nuxt|\.output|\.svelte-kit|\.turbo|\.cache|\.yarn|\.git|\.idea|\.vscode|coverage|htmlcov|__generated__|generated|\.eggs|.*\.egg-info)$/i;
// Common names for real source folders too, so they only count as output outside src/.
const OUTPUT_DIR = /^(build|out|target|obj)$/i;
const SECRET = /^\.env|\.env$|^\.(npmrc|pypirc|netrc|htpasswd)$|^id_(rsa|dsa|ecdsa|ed25519)|\.(pem|key|p12|pfx|jks|keystore|asc|gpg)$|(^|[._-])(secrets?|credentials?|passwords?|keys|api[-_]?keys?|private[-_]?keys?)([._-]|$)/i;
const GENERATED = /[.-]min\.|\.bundle\.|\.chunk\.|\.(generated|gen|g)\.|_pb2(_grpc)?\.py$|\.pb\.|\.designer\.cs$/i;

/** Why a file is never read, or null if it may be. */
export function skipReason({ path, size }: TreeFile): string | null {
  const dirs = path.split("/").slice(0, -1);
  const name = baseName(path);
  if (SECRET.test(name) || dirs.some((d) => /^\.?(secrets?|credentials?)$|^\.(ssh|aws|gnupg)$/i.test(d))) return "secret";
  const inSource = dirs.findIndex((d) => d === "src");
  if (dirs.some((d, i) => SKIP_DIR.test(d) || (OUTPUT_DIR.test(d) && (inSource < 0 || i < inSource)))) return "dependency or build output";
  if (GENERATED.test(name)) return "generated";
  if (size > MAX_FILE_BYTES) return "over 100 KB";
  return null;
}

/** Catches generated and minified files that only their content gives away. */
export function looksGenerated(content: string): boolean {
  if (content.includes("\0")) return true;
  if (/@generated\b|\bDO NOT EDIT\b|auto-?generated (by|file|from)/i.test(content.slice(0, 600))) return true;
  const lines = content.split("\n").length;
  return content.length > 5_000 && content.length / lines > 300;
}

const ENTRY = /^(main|index|app|server|cli|__main__|manage|wsgi|asgi|mod|lib|program|application)\.\w+$/i;
const ROUTE_FILE = /^(route|page|layout|urls|views|routes|router|controller)\.\w+$|\.(controller|route|routes|router)\.\w+$/i;
const ROUTE_DIR = /^(routes?|routers?|api|controllers?|handlers?|views|endpoints|pages|app)$/i;
const CORE_DIR = /^(src|lib|core|packages|server|client|services?|models?|internal|pkg|cmd|components|hooks|store|domain)$/i;
const TEST = /(^|\/)(tests?|test-d|__tests__|specs?|e2e|testing|__mocks__|fixtures|cypress)(\/|$)|[._-](test|spec|stories|e2e)\.\w+$|(^|\/)(test_[^/]+|conftest)\.py$/i;
const SIDE_DIR = /(^|\/)(examples?|docs?(_src)?|[\w-]*-docs|demos?|benchmarks?|bench|scripts?|tools|samples?|tutorials?|playgrounds?|website|\.github|\.storybook)\//i;
export const isTest = (path: string) => TEST.test(path);
/** Tests, examples, docs and tooling: they use the project rather than being part of how it works. */
export const isSide = (path: string) => TEST.test(path) || SIDE_DIR.test(path);
const LOW_VALUE = /\.d\.[mc]?ts$|(^|\/)(migrations|locales?|i18n|translations)\//i;
const CONFIG = /(^|\/)(\.[^/]+|[\w.-]*\.?(config|conf|setup|rc)|setup|noxfile|tasks|gulpfile|gruntfile|settings)\.\w+$/i;

/** Higher is more worth reading. */
export function importance({ path, size }: TreeFile, repoName: string): number {
  const dirs = path.split("/").slice(0, -1);
  const name = baseName(path);
  const depth = dirs.length;
  let score = 50 - 3 * Math.max(0, depth - 2);
  if (ENTRY.test(name)) score += depth <= 2 ? 30 : 4;
  if (ROUTE_FILE.test(name)) score += 14;
  if (dirs.some((d) => ROUTE_DIR.test(d))) score += 8;
  if (dirs.some((d) => CORE_DIR.test(d))) score += 12;
  if (dirs.some((d) => d.toLowerCase().replace(/[-_.]/g, "") === repoName.toLowerCase().replace(/[-_.]/g, ""))) score += 14;
  // A near-empty file explains nothing, and a huge one uses up the 1 MB for many others.
  score += size < 200 ? -30 : Math.min(8, Math.log2(size / 1_000 + 1) * 2) - Math.max(0, size / 1_000 - 30) / 5;
  if (SIDE_DIR.test(path)) score -= 40;
  if (LOW_VALUE.test(path)) score -= 35;
  if (languageOf(path) === "CSS") score -= 55;
  else if (TEST.test(path)) score -= 60;
  else if (CONFIG.test(path)) score -= 45;
  return score;
}

const isReadme = (path: string) => /^readme(\.(md|markdown|rst|txt))?$/i.test(path);
export const isTsConfig = (path: string) => /^(ts|js)config[\w.-]*\.json$/i.test(baseName(path));

/** Files that say how a project is started or used. */
export const isManifest = (path: string) => /^(package\.json|pyproject\.toml|setup\.cfg)$/.test(baseName(path));

export type Selection = {
  read: TreeFile[];
  /** Readable code files in the repo, whether or not they were chosen. */
  codeFiles: number;
  /** Code files left out on purpose, by reason. */
  skipped: Record<string, number>;
};

const FIRST_FILES = 45;
const FIRST_BYTES = 550_000;

/**
 * Chooses at most 80 files and 1 MB, best first, spreading the choice across folders.
 * Repos that don't fit are read in two rounds: `first` holds what round one read and how many of
 * those files import each path, so round two can add the files the code really depends on.
 */
export function selectFiles(files: TreeFile[], repoName: string, first?: { read: TreeFile[]; importers: Map<string, number> }): Selection {
  const skipped: Record<string, number> = {};
  const code: TreeFile[] = [];
  const support: TreeFile[] = [];
  for (const file of files) {
    const reason = skipReason(file);
    if (languageOf(file.path)) {
      if (reason) skipped[reason] = (skipped[reason] ?? 0) + 1;
      else code.push(file);
    } else if (!reason && (isReadme(file.path) || isTsConfig(file.path) || isManifest(file.path))) support.push(file);
  }
  const depth = (f: TreeFile) => f.path.split("/").length;
  const configs = support.filter((f) => isTsConfig(f.path) && !SIDE_DIR.test(f.path) && !TEST.test(f.path));
  const read = first ? [...first.read] : [
    ...support.filter((f) => isReadme(f.path)).slice(0, 1),
    ...configs.sort((a, b) => depth(a) - depth(b) || a.path.localeCompare(b.path)).slice(0, 6),
    ...support.filter((f) => isManifest(f.path) && !isSide(f.path)).sort((a, b) => depth(a) - depth(b) || a.path.localeCompare(b.path)).slice(0, 4),
  ];
  let bytes = read.reduce((sum, f) => sum + f.size, 0);
  const fits = read.length + code.length <= MAX_FILES && bytes + code.reduce((sum, f) => sum + f.size, 0) <= MAX_TOTAL_BYTES;
  const [maxFiles, maxBytes] = first || fits ? [MAX_FILES, MAX_TOTAL_BYTES] : [FIRST_FILES, FIRST_BYTES];
  const already = new Set(read.map((f) => f.path));

  // Each file taken from a folder makes the next one there a little less attractive,
  // but never so much that tests or config outrank source.
  const waiting = new Map<string, { file: TreeFile; score: number }[]>();
  for (const file of code) {
    if (already.has(file.path)) continue;
    const dir = dirName(file.path);
    waiting.set(dir, [...(waiting.get(dir) ?? []), { file, score: importance(file, repoName) + 12 * Math.log2((first?.importers.get(file.path) ?? 0) + 1) }]);
  }
  for (const list of waiting.values()) list.sort((a, b) => a.score - b.score || b.file.path.localeCompare(a.file.path));
  // Counted for the folder and its parent, so fifty small sibling folders can't fill the list either.
  const taken = new Map<string, number>();
  const take = (path: string) => {
    const dir = dirName(path);
    taken.set(dir, (taken.get(dir) ?? 0) + 1);
    if (dir) taken.set(`${dirName(dir)}/*`, (taken.get(`${dirName(dir)}/*`) ?? 0) + 1);
  };
  const crowd = (dir: string) => Math.min(16, (taken.get(dir) ?? 0) + (dir ? (taken.get(`${dirName(dir)}/*`) ?? 0) / 2 : 0));
  for (const { path } of read) if (languageOf(path)) take(path);
  while (read.length < maxFiles && waiting.size) {
    let best = "";
    let bestScore = -Infinity;
    for (const [dir, list] of waiting) {
      const score = list[list.length - 1].score - 1.5 * crowd(dir);
      if (score > bestScore) [best, bestScore] = [dir, score];
    }
    const list = waiting.get(best)!;
    const { file } = list.pop()!;
    if (!list.length) waiting.delete(best);
    if (bytes + file.size > maxBytes) continue;
    bytes += file.size;
    take(file.path);
    read.push(file);
  }
  return { read, codeFiles: code.length, skipped };
}

// ---------- outlines ----------

type Masked = {
  /** Comments blanked, strings kept. Same length and lines as the source. */
  code: string;
  /** Strings blanked too, so braces and keywords in it are real. */
  bare: string;
};

function masker(source: string) {
  const code = source.split("");
  const bare = source.split("");
  const blank = (list: string[], from: number, to: number) => {
    for (let i = from; i < to; i++) if (list[i] !== "\n") list[i] = " ";
  };
  return {
    comment: (from: number, to: number) => (blank(code, from, to), blank(bare, from, to)),
    text: (from: number, to: number) => blank(bare, from, to),
    done: (): Masked => ({ code: code.join(""), bare: bare.join("") }),
  };
}

/** End of a quoted string on one line, or -1. */
function quoteEnd(s: string, start: number): number {
  for (let i = start + 1; i < s.length && s[i] !== "\n"; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === s[start]) return i;
  }
  return -1;
}

function templateEnd(s: string, start: number): number {
  for (let i = start + 1; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "`") return i;
    else if (s[i] === "$" && s[i + 1] === "{") {
      let depth = 1;
      for (i += 2; i < s.length && depth; i++) {
        if (s[i] === "{") depth++;
        else if (s[i] === "}") depth--;
        else if (s[i] === "`" || s[i] === '"' || s[i] === "'") {
          const end = s[i] === "`" ? templateEnd(s, i) : quoteEnd(s, i);
          if (end > 0) i = end;
        }
      }
      i--;
    }
  }
  return -1;
}

function regexEnd(s: string, start: number): number {
  let inClass = false;
  for (let i = start + 1; i < s.length && s[i] !== "\n"; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "[") inClass = true;
    else if (s[i] === "]") inClass = false;
    else if (s[i] === "/" && !inClass) return i;
  }
  return -1;
}

export function maskBraces(s: string): Masked {
  const mask = masker(s);
  let last = "\n"; // last significant character, to tell a regex from a division
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    let end = -1;
    if (c === "/" && s[i + 1] === "/") {
      end = s.indexOf("\n", i);
      if (end < 0) end = s.length;
      mask.comment(i, end);
      i = end - 1;
      continue;
    }
    if (c === "/" && s[i + 1] === "*") {
      end = s.indexOf("*/", i + 2);
      end = end < 0 ? s.length : end + 2;
      mask.comment(i, end);
      i = end - 1;
      continue;
    }
    if (c === '"' || c === "'") end = quoteEnd(s, i);
    else if (c === "`") end = templateEnd(s, i);
    else if (c === "/" && ("\n(,=:[!&|?{};".includes(last) || /\b(return|typeof|case)\s*$/.test(s.slice(Math.max(0, i - 10), i)))) end = regexEnd(s, i);
    if (end > 0) {
      mask.text(i + 1, end);
      i = end;
    }
    if (!/\s/.test(c)) last = c;
  }
  return mask.done();
}

export function maskPython(s: string): Masked {
  const mask = masker(s);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "#") {
      const end = s.indexOf("\n", i);
      mask.comment(i, end < 0 ? s.length : end);
      if (end < 0) break;
      i = end;
    } else if (c === '"' || c === "'") {
      const triple = s.startsWith(c.repeat(3), i);
      let end = triple ? s.indexOf(c.repeat(3), i + 3) : quoteEnd(s, i);
      if (triple && end < 0) end = s.length;
      if (end < 0) continue;
      mask.text(i + 1, end);
      i = triple ? end + 2 : end;
    }
  }
  return mask.done();
}

const NOT_METHODS = new Set(["if", "for", "while", "switch", "catch", "function", "return", "with", "super", "else", "do", "sizeof", "match", "using", "lock"]);

/** True if the text after "name =" starts a function: function, x => or (...) =>. */
function startsFunction(bare: string, at: number): boolean {
  const rest = bare.slice(at, at + 2_000).replace(/^\s*(async\s+)?/, "");
  if (/^function\b/.test(rest) || /^[\w$]+\s*=>/.test(rest)) return true;
  const open = rest.replace(/^<[^(]*>(?=\()/, "");
  if (open[0] !== "(") return false;
  let depth = 0;
  for (let i = 0; i < open.length; i++) {
    if (open[i] === "(") depth++;
    else if (open[i] === ")" && --depth === 0) return /^\s*(:[^=;]+)?=>/.test(open.slice(i + 1));
  }
  return false;
}

function outlineScript({ bare }: Masked): OutlineItem[] {
  const items: OutlineItem[] = [];
  let depth = 0;
  let offset = 0;
  let cls: { name: string; exported: boolean; depth: number } | null = null;
  bare.split("\n").forEach((row, i) => {
    const line = i + 1;
    const add = (kind: OutlineItem["kind"], name: string, exported: boolean) => items.push({ line, kind, name, exported });
    if (depth === 0) {
      cls = null;
      const m = /^\s*(export\s+)?(default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(function\s*\*?|class|interface|type|enum|const|let|var|namespace)\s+([\w$]+)/.exec(row);
      const assigned = /^\s*(?:var\s+[\w$]+\s*=\s*)?((?:module\.)?exports(?:\.[\w$]+)?|[\w$]+(?:\.prototype)?\.[\w$]+)\s*=(?!=)/.exec(row);
      if (m) {
        const [, exp, , word, name] = m;
        const exported = Boolean(exp);
        if (word.startsWith("function")) add("function", name, exported);
        else if (word === "class") {
          add("class", name, exported);
          cls = { name, exported, depth: 0 };
        } else if (["const", "let", "var"].includes(word)) {
          const equals = /=(?![=>])/.exec(row.slice(m[0].length));
          const isFunction = equals !== null && startsFunction(bare, offset + m[0].length + equals.index + 1);
          if (isFunction) add("function", name, exported);
          else if (exported) add("value", name, true);
        } else if (exported) add("type", name, true);
      } else if (assigned) {
        const exported = /^(module\.)?exports/.test(assigned[1]);
        const isFunction = startsFunction(bare, offset + assigned[0].length);
        if (isFunction || exported) add(isFunction ? "function" : "value", assigned[1], exported);
      } else if (/^\s*export\s+default\b/.test(row)) add("value", "default", true);
    } else if (cls && depth === (cls as { depth: number }).depth + 1) {
      const m = /^\s*(?:(?:public|private|protected|static|async|override|readonly|get|set)\s+)*(\*?\s*#?[\w$]+)\s*(?:<[^(]*>)?\(/.exec(row);
      const owner = cls as { name: string; exported: boolean };
      if (m && !NOT_METHODS.has(m[1]) && !/;\s*$/.test(row)) add("function", `${owner.name}.${m[1].replace(/[*\s]/g, "")}`, false);
    }
    for (const c of row) {
      if (c === "{") depth++;
      else if (c === "}") depth = Math.max(0, depth - 1);
    }
    offset += row.length + 1;
  });
  // export { a, b as c }: mark what is already listed, add what is not.
  for (const m of bare.matchAll(/^\s*export\s+(?:type\s+)?\{([^}]*)\}/gm)) {
    const line = bare.slice(0, m.index).split("\n").length + (m[0].match(/^\s*\n/) ? 1 : 0);
    for (const part of m[1].split(",")) {
      const names = part.replace(/\btype\s+/, "").trim().split(/\s+as\s+/);
      if (!/^[\w$]+$/.test(names[0])) continue;
      const known = items.find((item) => item.name === names[0]);
      if (known) known.exported = true;
      else items.push({ line, kind: "value", name: names[1] ?? names[0], exported: true });
    }
  }
  return items.sort((a, b) => a.line - b.line);
}

function outlinePython({ bare }: Masked): OutlineItem[] {
  const items: OutlineItem[] = [];
  let cls = "";
  let inner = 0; // indentation of the current class's own methods
  bare.split("\n").forEach((row, i) => {
    const m = /^(\s*)(?:async\s+)?(def|class)\s+(\w+)/.exec(row);
    const indent = row.length - row.trimStart().length;
    if (!m) {
      if (row.trim() && indent === 0 && !/^[)\]}@]/.test(row)) cls = "";
      return;
    }
    const [, , word, name] = m;
    const exported = !name.startsWith("_");
    if (indent === 0) {
      items.push({ line: i + 1, kind: word === "class" ? "class" : "function", name, exported });
      cls = word === "class" ? name : "";
      inner = 0;
    } else if (cls && word === "def" && (!inner || indent === inner)) {
      inner = indent;
      items.push({ line: i + 1, kind: "function", name: `${cls}.${name}`, exported: false });
    }
  });
  return items;
}

function outlineOther({ bare }: Masked): OutlineItem[] {
  const items: OutlineItem[] = [];
  bare.split("\n").forEach((row, i) => {
    const line = i + 1;
    const type = /^\s*(?:[\w@()]+\s+)*?(class|interface|struct|enum|trait|protocol|object|record|module|defmodule)\s+([A-Z_][\w.]*)/.exec(row) ?? /^(type)\s+(\w+)\s+(?:struct|interface)\b/.exec(row);
    const fn =
      /^\s*(?:[\w()]+\s+)*?(?:func|fun|fn|def|defp|function|sub)\s+(?:\([^)]*\)\s*)?(?:self\.)?([\w$]+[?!]?)/.exec(row) ??
      /^\s*(?:[\w<>[\],*&:]+\s+)+\**([\w~]+)\s*\([^;]*\)?\s*(?:const\s*)?\{?\s*$/.exec(row);
    if (type) items.push({ line, kind: "class", name: type[2], exported: false });
    else if (fn && !NOT_METHODS.has(fn[1]) && !/^\s*(return|if|for|while|switch|else|new|throw|case|await|go|defer|match)\b/.test(row)) items.push({ line, kind: "function", name: fn[1], exported: false });
  });
  return items;
}

const maskFor = (language: string, source: string) => (language === "Python" ? maskPython(source) : maskBraces(source));

export function outline(path: string, source: string): Outline {
  const language = languageOf(path) ?? "Other";
  const masked = maskFor(language, source);
  const items =
    language === "CSS" ? []
    : language === "Python" ? outlinePython(masked)
    : language === "JavaScript" || language === "TypeScript" ? outlineScript(masked)
    : outlineOther(masked);
  return { path, language, lines: source.replace(/\n$/, "").split("\n").length, items };
}

// ---------- the import graph ----------

export function joinPath(dir: string, relative: string): string | null {
  const parts = dir ? dir.split("/") : [];
  for (const part of relative.split("/")) {
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

const SCRIPT_EXT = ["ts", "tsx", "js", "jsx", "mts", "cts", "mjs", "cjs", "d.ts", "vue", "svelte"];

export function scriptFile(target: string | null, all: Set<string>): string | null {
  if (target === null) return null;
  if (all.has(target)) return target;
  const swapped = /\.[mc]?jsx?$/.test(target) ? [target.replace(/js(x?)$/, "ts$1"), target.replace(/jsx?$/, "tsx")] : [];
  const index = target ? `${target}/index` : "index";
  return [...swapped, ...SCRIPT_EXT.map((e) => `${target}.${e}`), ...SCRIPT_EXT.map((e) => `${index}.${e}`)].find((p) => all.has(p)) ?? null;
}

type Alias = { pattern: string; targets: string[] };
type AliasScope = { dir: string; aliases: Alias[]; base: string | null };

/** Path aliases from every tsconfig or jsconfig that was read, nearest folder first. */
export function readAliases(configs: Map<string, string>): AliasScope[] {
  const parsed = new Map<string, Record<string, unknown>>();
  for (const [path, content] of configs) {
    try {
      // Comments and trailing commas are allowed in these files.
      const value: unknown = JSON.parse(maskBraces(content).code.replace(/,(\s*[}\]])/g, "$1"));
      if (typeof value === "object" && value) parsed.set(path, value as Record<string, unknown>);
    } catch {
      // An unreadable config only costs its aliases.
    }
  }
  const options = (path: string, hops = 0): { dir: string; base: string | null; paths: Record<string, unknown> | null } => {
    const config = parsed.get(path);
    const dir = dirName(path);
    if (!config || hops > 4) return { dir, base: null, paths: null };
    const own = (config.compilerOptions ?? {}) as Record<string, unknown>;
    const base = typeof own.baseUrl === "string" ? joinPath(dir, own.baseUrl) : null;
    if (own.paths && typeof own.paths === "object") return { dir, base, paths: own.paths as Record<string, unknown> };
    for (const parent of [config.extends].flat()) {
      if (typeof parent !== "string" || !parent.startsWith(".")) continue;
      const target = joinPath(dir, parent);
      const found = [target, `${target}.json`].find((p) => p !== null && parsed.has(p));
      if (!found) continue;
      const inherited = options(found, hops + 1);
      if (inherited.paths || inherited.base !== null) return { ...inherited, base: base ?? inherited.base };
    }
    return { dir, base, paths: null };
  };
  return [...parsed.keys()]
    .map((path) => {
      const { dir, base, paths } = options(path);
      const aliases = Object.entries(paths ?? {}).map(([pattern, targets]) => ({
        pattern,
        targets: (Array.isArray(targets) ? targets : [])
          .filter((t): t is string => typeof t === "string")
          .map((t) => joinPath(base ?? dir, t))
          .filter((t): t is string => t !== null),
      }));
      return { dir: dirName(path), aliases, base };
    })
    .filter((scope) => scope.aliases.length || scope.base !== null)
    .sort((a, b) => b.dir.length - a.dir.length);
}

function resolveScript(from: string, spec: string, all: Set<string>, scopes: AliasScope[]): string | null {
  if (/^\.\.?(\/|$)/.test(spec)) return scriptFile(joinPath(dirName(from), spec), all);
  for (const { dir, aliases, base } of scopes) {
    if (dir && !from.startsWith(`${dir}/`)) continue;
    for (const { pattern, targets } of aliases) {
      const [head, tail] = pattern.split("*");
      const exact = tail === undefined;
      if (exact ? spec !== pattern : !(spec.startsWith(head) && spec.endsWith(tail) && spec.length >= head.length + tail.length)) continue;
      const middle = exact ? "" : spec.slice(head.length, spec.length - tail.length);
      for (const target of targets) {
        const found = scriptFile(joinPath("", target.replace("*", () => middle)), all);
        if (found) return found;
      }
    }
    const found = base !== null ? scriptFile(joinPath(base, spec), all) : null;
    if (found) return found;
  }
  return null;
}

const TYPE_IMPORT = /^(import|export)\s+(type\s+(?!from\b|,)|\{\s*(type\s+[\w$]+(\s+as\s+[\w$]+)?\s*,?\s*)+\}\s*from)/;

function scriptImports({ code, bare }: Masked, runtimeOnly: boolean): string[] {
  const found: string[] = [];
  const patterns = [
    /\b(?:import|export)\b[^;'"()]*?\bfrom\s*(["'])([^"'\n]+)\1/g,
    /\bimport\s*(["'])([^"'\n]+)\1/g,
    /\b(?:import|require)\s*\(\s*(["'])([^"'\n]+)\1/g,
  ];
  for (const pattern of patterns)
    for (const m of code.matchAll(pattern))
      // The keyword must be real code, not words inside a string.
      if (bare[m.index] === code[m.index] && !(runtimeOnly && TYPE_IMPORT.test(m[0]))) found.push(m[2]);
  return found;
}

export function pythonModule(root: string, dotted: string[], all: Set<string>): string | null {
  const base = [root, ...dotted].filter(Boolean).join("/");
  return [`${base}.py`, base ? `${base}/__init__.py` : "__init__.py"].find((p) => all.has(p)) ?? null;
}

function pythonImports(from: string, { bare }: Masked, all: Set<string>): string[] {
  const found: (string | null)[] = [];
  // Absolute imports start at a folder that is not itself a package: next to the script, src/, or the repo root.
  const roots: string[] = [];
  for (let dir = dirName(from); ; dir = dirName(dir)) {
    if (!all.has(dir ? `${dir}/__init__.py` : "__init__.py")) roots.push(dir);
    if (!dir) break;
  }
  roots.push("src", "lib");
  const absolute = (dotted: string[]) => roots.map((root) => pythonModule(root, dotted, all)).find(Boolean) ?? null;
  const joined = bare.replace(/\\\n/g, "  ");

  for (const m of joined.matchAll(/^[ \t]*import[ \t]+([^\n;]+)/gm))
    for (const part of m[1].split(",")) found.push(absolute(part.trim().split(/\s+as\s+/)[0].trim().split(".")));

  for (const m of joined.matchAll(/^[ \t]*from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(\([^)]*\)|[^\n;]+)/gm)) {
    const [, dots, module, list] = m;
    const dotted = module ? module.split(".") : [];
    let base: string | null = null;
    if (dots) {
      base = dirName(from);
      for (let up = 1; up < dots.length && base !== null; up++) base = base ? dirName(base) : null;
      if (base === null) continue;
    }
    const look = (path: string[]) => (base === null ? absolute(path) : pythonModule(base, path, all));
    const names = list.replace(/[()]/g, "").split(",").map((n) => n.trim().split(/\s+/)[0]).filter((n) => /^\w+$/.test(n));
    // "from pkg import name": name may be a module of its own, or something defined in pkg.
    const modules = names.map((name) => look([...dotted, name]));
    found.push(...modules);
    if (!names.length || modules.some((x) => !x)) found.push(look(dotted));
  }
  return found.filter((p): p is string => p !== null);
}

/** Edges between the files that were read. `all` is every path in the repo, so names resolve correctly. */
export function importGraph(files: { path: string; content: string }[], all: Set<string>, configs: Map<string, string>): Edge[] {
  const index = new Map(files.map((f, i) => [f.path, i]));
  const real = importTargets(files, all, configs, true);
  return importTargets(files, all, configs).flatMap((targets, from) =>
    targets.flatMap((target): Edge[] => {
      const to = index.get(target);
      if (to === undefined || to === from) return [];
      return [real[from].includes(target) ? { from, to } : { from, to, types: true }];
    }),
  );
}

/** For each file, the repo files it imports, whether or not we have read them. */
export function importTargets(files: { path: string; content: string }[], all: Set<string>, configs: Map<string, string>, runtimeOnly = false): string[][] {
  const scopes = readAliases(configs);
  return files.map(({ path, content }) => {
    const language = languageOf(path) ?? "";
    if (!hasImportGraph(language)) return [];
    const masked = maskFor(language, content);
    // Python's own way of importing only types.
    if (runtimeOnly && language === "Python") masked.bare = masked.bare.replace(/^([ \t]*)if[ \t]+(?:\w+\.)?TYPE_CHECKING:[^\n]*(?:\n(?:\1[ \t]+[^\n]*|[ \t]*(?=\n)))*/gm, (block) => block.replace(/[^\n]/g, " "));
    const targets =
      language === "Python" ? pythonImports(path, masked, all) : scriptImports(masked, runtimeOnly).map((spec) => resolveScript(path, spec, all, scopes));
    return [...new Set(targets)].filter((t) => t !== null);
  });
}

// ---------- what AI gets ----------

export const MAX_MAP_CHARS = 80_000; // about 25,000 tokens of paths and names
const MAX_README = 4_000;

export type MapFile = { path: string; lines: number; outline: string[]; imports: number[] };
export type MapRequest = { repo: string; description: string; readme: string; files: MapFile[] };

/** Outlines, graph and a short README, shortened until they fit the cap. */
export function mapRequest(repo: string, description: string, readme: string, outlines: Outline[], edges: Edge[]): MapRequest {
  const build = (perFile: number): MapRequest => ({
    repo,
    description: description.slice(0, 300),
    readme: readme.slice(0, MAX_README),
    files: outlines.map((o, i) => {
      const best = [...o.items].sort((a, b) => Number(b.exported) - Number(a.exported) || a.line - b.line).slice(0, perFile);
      return {
        path: o.path,
        lines: o.lines,
        outline: best.sort((a, b) => a.line - b.line).map((x) => `${x.exported ? "export " : ""}${x.kind} ${x.name}`.slice(0, 100) + `:${x.line}`),
        imports: edges.filter((e) => e.from === i).map((e) => e.to),
      };
    }),
  });
  for (const perFile of [40, 25, 15, 8, 4, 0]) {
    const request = build(perFile);
    if (JSON.stringify(request).length <= MAX_MAP_CHARS || perFile === 0) return request;
  }
  return build(0);
}

// ---------- components ----------

/** The no-AI map: files grouped by folder, splitting the biggest until there are enough groups. */
export function groupByFolder(paths: string[]): Component[] {
  type Group = { dir: string; files: string[] };
  const split = ({ dir, files }: Group): Group[] => {
    const parts = new Map<string, string[]>();
    for (const path of files) {
      const rest = dir ? path.slice(dir.length + 1) : path;
      const next = rest.includes("/") ? (dir ? `${dir}/` : "") + rest.slice(0, rest.indexOf("/")) : dir;
      parts.set(next, [...(parts.get(next) ?? []), path]);
    }
    return [...parts].map(([d, f]) => ({ dir: d, files: f }));
  };
  let groups = split({ dir: "", files: paths });
  for (let tries = 0; groups.length < 5 && tries < 12; tries++) {
    const options = groups
      .filter((g) => g.files.length > 2)
      .sort((a, b) => b.files.length - a.files.length)
      .map((g) => ({ group: g, parts: split(g) }))
      .find(({ group, parts }) => parts.length > 1 || parts[0].dir !== group.dir);
    if (!options) break;
    groups = [...groups.filter((g) => g !== options.group), ...options.parts];
  }
  groups.sort((a, b) => b.files.length - a.files.length);
  const rest = groups.length > 8 ? groups.splice(7).flatMap((g) => g.files) : [];
  const made = groups.map(({ dir, files }) => ({ name: dir || "Top-level files", purpose: dir ? `Files in ${dir}` : "Files at the top of the repo", files }));
  if (rest.length) made.push({ name: "Other folders", purpose: "Files from the smaller folders", files: rest });
  return made.map((g, i) => ({ id: `folder-${i + 1}`, ...g }));
}

export type Link = { from: string; to: string; imports: number };

/** Arrows between components, counted from the real import graph. */
export function componentLinks(components: Component[], outlines: Outline[], edges: Edge[]): Link[] {
  const home = new Map(components.flatMap((c) => c.files.map((f) => [f, c.id] as const)));
  const links = new Map<string, Link>();
  for (const { from, to } of edges) {
    const a = home.get(outlines[from].path);
    const b = home.get(outlines[to].path);
    if (!a || !b || a === b) continue;
    const key = `${a}>${b}`;
    const link = links.get(key) ?? { from: a, to: b, imports: 0 };
    link.imports++;
    links.set(key, link);
  }
  return [...links.values()];
}

/** Users before what they use: order by outgoing minus incoming imports, then rank by the longest chain. */
export function rankComponents(components: Component[], links: Link[]) {
  const left = new Set(components.map((c) => c.id));
  const order: string[] = [];
  while (left.size) {
    let best = "";
    let bestScore = -Infinity;
    for (const id of left) {
      let score = 0;
      for (const l of links) if (left.has(l.from) && left.has(l.to)) score += l.from === id ? l.imports : l.to === id ? -l.imports : 0;
      if (score > bestScore) [best, bestScore] = [id, score];
    }
    left.delete(best);
    order.push(best);
  }
  const at = new Map(order.map((id, i) => [id, i]));
  const rank = new Map<string, number>();
  for (const id of order)
    rank.set(id, Math.max(0, ...links.filter((l) => l.to === id && at.get(l.from)! < at.get(id)!).map((l) => rank.get(l.from)! + 1)));
  const linked = new Set(links.flatMap((l) => [l.from, l.to]));
  const last = Math.max(0, ...rank.values());
  for (const id of order) if (!linked.has(id) && linked.size) rank.set(id, last + 1);
  return { order, rank };
}
