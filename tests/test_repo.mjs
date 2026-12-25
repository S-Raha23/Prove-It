import assert from "node:assert/strict";
import { test } from "node:test";
import { componentLinks, groupByFolder, importGraph, looksGenerated, mapRequest, MAX_MAP_CHARS, outline, selectFiles, skipReason } from "../lib/repo.ts";

const names = (path, source) => outline(path, source).items.map((i) => `${i.line}${i.exported ? "+" : ""} ${i.kind} ${i.name}`);
const graph = (files, extra = [], configs = {}) => {
  const list = Object.entries(files).map(([path, content]) => ({ path, content }));
  return importGraph(list, new Set([...Object.keys(files), ...extra]), new Map(Object.entries(configs))).map((e) => `${list[e.from].path} > ${list[e.to].path}`);
};

test("skips secrets, dependencies, output, generated and large files", () => {
  const why = (path, size = 1000) => skipReason({ path, size });
  for (const p of [".env.local", "config/.env", "deploy/server.pem", "src/credentials.ts", "app/secrets.py", "id_rsa", "src/api_keys.js", ".aws/config.py"]) assert.equal(why(p), "secret", p);
  for (const p of ["node_modules/a/index.js", "dist/a.js", "build/a.js", "vendor/x.go", "venv/lib/a.py", "packages/a/dist/i.js"]) assert.equal(why(p), "dependency or build output", p);
  for (const p of ["a.min.js", "api_pb2.py", "types.generated.ts"]) assert.equal(why(p), "generated", p);
  assert.equal(why("src/big.ts", 100_001), "over 100 KB");
  for (const p of ["src/build/index.ts", "src/keyboard.ts", "src/monkeys.py", "lib/tokenizer.ts", "src/environment.ts"]) assert.equal(why(p), null, p);
  assert.ok(looksGenerated("// Code generated. DO NOT EDIT.\nx"));
  assert.ok(looksGenerated("a".repeat(6000)));
  assert.ok(!looksGenerated("const a = 1;\n".repeat(900)));
});

test("ranks entry points and source above tests, config and styles, within the limits", () => {
  const files = [
    ...Array.from({ length: 300 }, (_, i) => ({ path: `src/core/f${i}.ts`, size: 3000 })),
    ...Array.from({ length: 300 }, (_, i) => ({ path: `tests/t${i}.test.ts`, size: 3000 })),
    { path: "src/index.ts", size: 2000 }, { path: "src/deep/a/b/c/hub.ts", size: 2000 }, { path: "src/api/users/route.ts", size: 2000 }, { path: "src/style.css", size: 2000 },
    { path: "vite.config.ts", size: 900 }, { path: "README.md", size: 5000 }, { path: "tsconfig.json", size: 300 }, { path: "logo.png", size: 90 },
  ];
  const first = selectFiles(files, "demo");
  assert.ok(first.read.length < 80, "big repos are read in two rounds");
  const { read, codeFiles } = selectFiles(files, "demo", { read: first.read, importers: new Map([["src/deep/a/b/c/hub.ts", 9]]) });
  assert.deepEqual(read.slice(0, first.read.length), first.read);
  assert.ok(read.some((f) => f.path === "src/deep/a/b/c/hub.ts"), "round two adds what the code imports");
  const paths = read.map((f) => f.path);
  assert.equal(read.length, 80);
  assert.equal(codeFiles, 605);
  for (const p of ["README.md", "tsconfig.json", "src/index.ts", "src/api/users/route.ts"]) assert.ok(paths.includes(p), p);
  assert.ok(!paths.some((p) => /test|css|config\.ts/.test(p)));
  const big = Array.from({ length: 60 }, (_, i) => ({ path: `src/f${i}.ts`, size: 90_000 }));
  const heavy = selectFiles(big, "demo", { read: selectFiles(big, "demo").read, importers: new Map() }).read;
  assert.ok(heavy.length > 8);
  assert.ok(heavy.reduce((s, f) => s + f.size, 0) <= 1_000_000);
});

test("outlines JavaScript and TypeScript", () => {
  assert.deepEqual(names("a.ts", `// function no() {}
import x from "./x";
export async function load<T>(a: T) { function inner() {} }
export const add = (a: number, b = "}"): number => a + b;
const local = 5;
export const LIMIT = 10;
export default class Store<T> extends Base {
  private items = [];
  get(id: string) { if (id) { return 1 } }
  async save(): Promise<void> {
  }
}
const text = \`export function fake() { \${add(1, "{")} \`;
const re = /["'{]/;
interface Hidden {}
export interface Shape { a: string }
function last() {}
export { last, text as label };`), ["3+ function load", "4+ function add", "6+ value LIMIT", "7+ class Store", "9 function Store.get", "10 function Store.save", "16+ type Shape", "17+ function last", "18+ value label"]);
  assert.deepEqual(names("b.js", "var app = exports = module.exports = {};\napp.init = function init() {\n};\nmodule.exports.go = () => 1;\nexports.NAME = 'x';"),
    ["2 function app.init", "4+ function module.exports.go", "5+ value exports.NAME"]);
});

test("outlines Python and other languages", () => {
  assert.deepEqual(names("a.py", `"""def fake(): pass"""
class Box(Base):
    size = 1

    def open(self):
        def helper(): pass
        return "class No:"

    async def close(self): ...

# def nope(): pass
def _private(): pass
async def main(): pass`), ["2+ class Box", "5 function Box.open", "9 function Box.close", "12 function _private", "13+ function main"]);
  assert.deepEqual(names("a.go", "type Server struct {\n}\nfunc (s *Server) Run(a int) error {\n\tif x(a) {\n\t}\n}\nfunc main() {"), ["1 class Server", "3 function Run", "7 function main"]);
  assert.deepEqual(names("a.rs", "pub struct Node {\n}\npub fn go<'a>(x: &'a str) {"), ["1 class Node", "3 function go"]);
});

test("resolves relative imports, aliases and re-exports", () => {
  assert.deepEqual(graph({
    "src/a.ts": `import { b } from "./b.js";\nimport type { C } from '../lib';\nconst d = await import("./d");\nconst s = 'import z from "./b"';\n// import "./no"\nimport react from "react";`,
    "src/b.ts": `export * from "./d";\nconst e = require("./sub/e");`,
    "src/d.tsx": "", "lib/index.ts": "", "src/sub/e.js": "", "src/no.ts": "",
  }), ["src/a.ts > src/b.ts", "src/a.ts > lib/index.ts", "src/a.ts > src/d.tsx", "src/b.ts > src/d.tsx", "src/b.ts > src/sub/e.js"]);
  assert.deepEqual(graph(
    { "web/app/page.tsx": `import x from "@/lib/x";\nimport {\n  y,\n} from "~utils";\nimport z from "plain/z";`, "web/src/lib/x.ts": "", "web/src/utils/index.ts": "", "web/plain/z.ts": "" }, [],
    { "web/tsconfig.json": `{ // comment\n "extends": "../tsconfig.base", "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"], "~utils": ["src/utils"], }, } }` },
  ), ["web/app/page.tsx > web/src/lib/x.ts", "web/app/page.tsx > web/src/utils/index.ts", "web/app/page.tsx > web/plain/z.ts"]);
  assert.deepEqual(graph({ "app/a.ts": `import "#x/b"`, "shared/b.ts": "" }, [],
    { "app/tsconfig.json": `{"extends":"../base.json"}`, "base.json": `{"compilerOptions":{"paths":{"#x/*":["./shared/*"]}}}` }), ["app/a.ts > shared/b.ts"]);
});

test("resolves Python imports", () => {
  assert.deepEqual(graph({
    "src/pkg/__init__.py": "from .core import (\n    Thing,  # note\n    other,\n)\nfrom . import utils",
    "src/pkg/core.py": "import json\nfrom pkg.sub.deep import x\nfrom ..outside import y\nimport pkg.utils as u, os",
    "src/pkg/utils.py": "'''\nfrom .core import no\n'''\nif True:\n    from pkg import core",
    "src/pkg/sub/deep.py": "from ..utils import z", "src/pkg/json.py": "",
  }, ["src/pkg/sub/__init__.py"]), [
    "src/pkg/__init__.py > src/pkg/core.py", "src/pkg/__init__.py > src/pkg/utils.py",
    "src/pkg/core.py > src/pkg/utils.py", "src/pkg/core.py > src/pkg/sub/deep.py",
    "src/pkg/utils.py > src/pkg/core.py", "src/pkg/sub/deep.py > src/pkg/utils.py",
  ]);
  assert.deepEqual(graph({ "scripts/run.py": "import helper", "scripts/helper.py": "" }), ["scripts/run.py > scripts/helper.py"]);
});

test("tells type-only imports apart", () => {
  const kinds = (path, content, target) => importGraph([{ path, content }, { path: target, content: "" }], new Set([path, target, "p/__init__.py"]), new Map()).map((e) => Boolean(e.types));
  assert.deepEqual(kinds("a.ts", "import type { X } from './b';", "b.ts"), [true]);
  assert.deepEqual(kinds("a.ts", "import {type X, type Y as Z} from './b';", "b.ts"), [true]);
  assert.deepEqual(kinds("a.ts", "import {type X, y} from './b';", "b.ts"), [false]);
  assert.deepEqual(kinds("a.ts", "import type from './b';", "b.ts"), [false]);
  assert.deepEqual(kinds("a.ts", "import type { X } from './b';\nimport { y } from './b';", "b.ts"), [false]);
  assert.deepEqual(kinds("p/a.py", "import typing as t\nif t.TYPE_CHECKING:\n    import re\n\n    from .b import X\n", "p/b.py"), [true]);
  assert.deepEqual(kinds("p/a.py", "if t.TYPE_CHECKING:\n    import re\nfrom .b import X\n", "p/b.py"), [false]);
});

test("groups by folder, links components and keeps the AI request within its cap", () => {
  const paths = ["main.py", ...["a", "b", "c"].flatMap((d) => [1, 2, 3].map((n) => `src/${d}/${n}.py`)), "docs/conf.py"];
  const groups = groupByFolder(paths);
  assert.ok(groups.length >= 4 && groups.length <= 8);
  assert.deepEqual(groups.flatMap((g) => g.files).sort(), [...paths].sort());
  assert.ok(groupByFolder(Array.from({ length: 40 }, (_, i) => `d${i}/x.py`)).length === 8);
  const outlines = paths.map((p) => outline(p, ""));
  const links = componentLinks([{ id: "x", files: ["main.py"] }, { id: "y", files: ["src/a/1.py", "src/a/2.py"] }], outlines, [{ from: 0, to: 1 }, { from: 0, to: 2 }, { from: 1, to: 2 }]);
  assert.deepEqual(links, [{ from: "x", to: "y", imports: 2 }]);
  const big = Array.from({ length: 80 }, (_, i) => outline(`src/some/long/folder/name/file${i}.ts`, "export function aRatherLongFunctionName() {}\n".repeat(200)));
  assert.ok(JSON.stringify(mapRequest("o/r", "", "x".repeat(9000), big, [])).length <= MAX_MAP_CHARS);
});
