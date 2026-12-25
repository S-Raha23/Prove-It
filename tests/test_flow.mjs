import assert from "node:assert/strict";
import { test } from "node:test";
import { drawMap, findCalls, findEntries, findUnread, leftOut, reach } from "../lib/flow.ts";
import { importGraph, importTargets, outline } from "../lib/repo.ts";

const scan = (files, extra = []) => {
  const list = Object.entries(files).map(([path, content]) => ({ path, content }));
  const all = new Set([...Object.keys(files), ...extra]);
  const outlines = list.map((f) => outline(f.path, f.content));
  return { list, all, outlines, edges: importGraph(list, all, new Map()), sources: new Map(Object.entries(files)) };
};
const entries = (files, manifests = {}, extra = []) => {
  const s = scan(files, [...Object.keys(manifests), ...extra]);
  return findEntries({ ...s, manifests: new Map(Object.entries(manifests)) }).map((e) => [s.outlines[e.file].path, e.why]);
};

test("finds where a program starts, and says why", () => {
  const lib = { "source/index.ts": "export { a } from './a.js';\n", "source/a.ts": "export function a() {}\n", "cli.js": "require('./source/index');\n" };
  assert.deepEqual(entries(lib, { "package.json": '{"exports":{"types":"./distribution/index.d.ts","default":"./distribution/index.js"},"bin":{"go":"cli.js"}}' }), [["cli.js", "command: go"], ["source/index.ts", "package entry"]]);
  const py = { "src/web/__init__.py": "from .cli import main\n", "src/web/cli.py": "def main():\n    pass\n", "src/web/__main__.py": "from .cli import main\nmain()\n", "tests/run.py": "if __name__ == '__main__':\n    pass\n" };
  assert.deepEqual(entries(py, { "pyproject.toml": '[project]\nname = "web"\n\n[project.scripts]\nweb = "web.cli:main"\n\n[tool.x]\ny = "web.no:main"\n' }), [["src/web/cli.py", "command: web"], ["src/web/__init__.py", "public API"], ["src/web/__main__.py", "python -m"]]);
  assert.deepEqual(entries({ "server.js": "const express = require('express');\nconst app = express();\napp.listen(3000);\n", "note.js": "// app.listen(1) with express\n" }), [["server.js", "starts a server"]]);
  assert.deepEqual(entries({ "app/api/users/route.ts": "export function GET() {}\n" }), [["app/api/users/route.ts", "route"]]);
  assert.deepEqual(entries({ "main.go": "package main\n\nfunc main() {\n}\n" }), [["main.go", "main function"]]);
  assert.deepEqual(entries({ "x.js": "require('./y');\n", "y.js": "exports.y = 1;\n" }), [["x.js", "nothing imports it"]]);
  assert.deepEqual(entries(lib, { "package.json": "{oops" }), [["cli.js", "nothing imports it"]]);
});

test("lists real calls across files, and nothing that only looks like one", () => {
  const files = {
    "a.ts": "import { load, Box } from './b';\n\nexport function go() {\n  // load(1)\n  return load(2);\n}\n\nexport function make() {\n  return new Box().unwrapAll().get();\n}\n",
    "b.ts": "export function load(x) {\n  return x;\n}\n\nexport function unused() {}\n\nexport class Box {\n  unwrapAll() {\n    return this;\n  }\n  get() {\n    return 1;\n  }\n}\n",
    "c.ts": "export function other() {\n  return load(3);\n}\n",
  };
  const s = scan(files);
  assert.deepEqual(findCalls(s.outlines, files, s.edges).map((c) => [c.from, c.fromLine, c.to, c.toLine]).sort((x, y) => x[3] - y[3]), [[0, 3, 1, 1], [0, 8, 1, 7], [0, 8, 1, 8]]);
  const own = { "k.ts": "export class K {\n  run() {\n    return this.#step(1);\n  }\n  #step(n) {\n    return n ? this.#step(n - 1) : other.run();\n  }\n}\n" };
  const k = scan(own);
  assert.deepEqual(findCalls(k.outlines, own, k.edges), [{ from: 0, fromLine: 2, to: 0, toLine: 5 }]);
});

test("names important files that weren't read", () => {
  const s = scan({ "src/a.py": "from . import core\n", "src/b.py": "from .core import x\n", "tests/t.py": "from src import small\n" }, ["src/__init__.py", "src/core.py", "src/small.py", "src/style.css"]);
  const tree = [["src/core.py", 130_000], ["src/small.py", 900], ["src/style.css", 200_000], ["src/a.py", 10], ["src/lonely.py", 900]].map(([path, size]) => ({ path, size }));
  assert.deepEqual(findUnread(tree, s.outlines, importTargets(s.list, s.all, new Map(), true)), [{ path: "src/core.py", why: "over 100 KB", importers: [0, 1] }]);
});

// 7 parts with 8 files each, all importing the next part's files, plus 30 tests.
const parts = Array.from({ length: 7 }, (_, p) => ({ id: `part-${p}`, name: `Part number ${p}`, purpose: "", files: Array.from({ length: 8 }, (_, f) => `src/p${p}/f${f}.ts`) }));
const outlines = [...parts.flatMap((p) => p.files), ...Array.from({ length: 30 }, (_, i) => `test/t${i}.test.ts`)].map((path) => ({ path, language: "TypeScript", lines: 10, items: [] }));
const edges = [];
for (let p = 0; p < 6; p++) for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) if ((a + b) % 2) edges.push({ from: p * 8 + a, to: (p + 1) * 8 + b });
for (let i = 0; i < 30; i++) edges.push({ from: 56 + i, to: i });
const big = { components: parts, outlines, edges, entries: [{ file: 0, why: "package entry" }], unread: [{ path: "src/huge.ts", why: "over 100 KB", importers: [1, 2] }] };

test("draws a big repo without clutter, and accounts for every file", () => {
  for (const [width, view] of [[900, {}], [1240, {}], [640, {}], [540, { compact: true }], [328, {}], [328, { compact: true }]]) {
    const d = drawMap(big, { width, ...view });
    const at = `at ${width}${view.compact ? " compact" : ""}`;
    assert.equal(leftOut(outlines).tests, 30);
    assert.equal(new Set(d.frames.flatMap((f) => [...f.files, ...f.more])).size, 57, `every main file is drawn or counted ${at}`);
    assert.ok(d.nodes.size <= 32, `${d.nodes.size} files ${at}`);
    const into = d.tree.map((e) => e.to);
    assert.equal(new Set(into).size, into.length, `one arrow into each file ${at}`);
    if (d.stacked) assert.equal(d.tree.length, 0);
    else assert.ok(d.tree.length > 8 && d.tree.every((e) => d.nodes.get(e.from).column < d.nodes.get(e.to).column || (d.nodes.get(e.from).column === d.nodes.get(e.to).column && d.nodes.get(e.from).y < d.nodes.get(e.to).y)), `arrows run left to right or down ${at}`);
    for (const f of d.frames) {
      assert.ok(f.x >= 0 && f.x + f.w <= width, `inside the page ${at}`);
      for (const g of d.frames) assert.ok(f === g || f.x + f.w <= g.x || g.x + g.w <= f.x || f.y + f.h <= g.y || g.y + g.h <= f.y, `${f.id} overlaps ${g.id} ${at}`);
      for (const i of f.files) assert.ok(d.nodes.get(i).y + 40 <= f.y + f.h, `files stay in their frame ${at}`);
    }
  }
  const hidden = drawMap(big, { width: 900 }).frames.flatMap((f) => f.more)[0];
  assert.ok(drawMap(big, { width: 900, must: [outlines[hidden].path] }).nodes.has(hidden), "a chosen file is always drawn");
});

test("traces in both directions, through loops", () => {
  const loop = [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 1 }, { from: 3, to: 2 }];
  assert.deepEqual([...reach(0, loop)].sort(), [1, 2]);
  assert.deepEqual([...reach(2, loop, true)].sort(), [0, 1, 3]);
});
