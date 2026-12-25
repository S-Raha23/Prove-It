import assert from "node:assert/strict";
import { test } from "node:test";
import { importGraph, outline } from "../lib/repo.ts";
import {
  breaksCandidates, breaksQuestion, checkEvidence, componentStatus, excerpt, githubLink, importStatement, locate, makeEdit,
  markBreaks, markOrder, pythonFunctions, rereadFirst, seemsFromPicks, shuffle, stepsInOrder,
} from "../lib/questions.ts";

const code = ["function a() {", "  if (x > 1) {", "    return x;", "  }", "}", "", "function b() {", "    return x;", "}"];

test("finds a quote only if it is really there, and corrects its lines", () => {
  assert.deepEqual(locate(code, "if (x > 1) {", 40), { start: 2, end: 2, quote: "  if (x > 1) {" });
  assert.deepEqual(locate(code, "return x;", 9), { start: 8, end: 8, quote: "    return x;" });
  assert.deepEqual(locate(code, "if (x > 1) {\nreturn x;", 1), { start: 2, end: 3, quote: "  if (x > 1) {\n    return x;" });
  assert.equal(locate(code, "if (x >= 1) {", 2), null);
  assert.equal(locate(code, "}", 4), null, "too short to prove anything");
  const sources = { "a.js": code.join("\r\n") };
  assert.ok(checkEvidence(sources, { file: "a.js", start: 2, end: 2, quote: "  if (x > 1) {" }));
  assert.ok(!checkEvidence(sources, { file: "a.js", start: 3, end: 3, quote: "  if (x > 1) {" }));
  assert.ok(!checkEvidence(sources, { file: "b.js", start: 2, end: 2, quote: "  if (x > 1) {" }));
});

test("cuts a whole function with its comments", () => {
  const js = "import x from 'y';\n\n// Why.\nexport function go(\n  a,\n) {\n  if (a) {\n    b();\n  }\n  return 1;\n}\n\nfunction other() {}\nother();";
  const cut = excerpt("a.js", js, outline("a.js", js).items, 4);
  assert.equal(cut.start, 3);
  assert.equal(cut.lines[0], "// Why.");
  assert.equal(cut.lines.at(-1), "}");
  const over = 'def g(\n    a: int\n) -> int: ...\n\n\ndef g(\n    a\n):\n    b = a\n    return b\n';
  assert.equal(excerpt('a.py', over, outline('a.py', over).items, 1).start, 6);
  const py = "def f(\n    a,\n) -> int:\n    if a:\n        return 1\n\n    b = 2\n    c = 3\n    return b\n\n\ndef g():\n    pass\n";
  assert.equal(excerpt("a.py", py, outline("a.py", py).items, 1).lines.at(-1), "    return b");
});

test("accepts one real edit and nothing else", () => {
  const c = { file: "a.js", start: 10, lines: ["  // note", "  if (a > b) {", "    go(); // now"] };
  assert.deepEqual(makeEdit(c, 11, "if (a >= b) {"), { line: 11, before: "  if (a > b) {", after: "  if (a >= b) {" });
  assert.equal(makeEdit(c, 11, "if  (a > b)  {"), null);
  assert.equal(makeEdit(c, 10, "// other"), null);
  assert.equal(makeEdit(c, 12, "go(); // later"), null);
  assert.equal(makeEdit(c, 11, "if (a) {\n x();"), null);
  assert.equal(makeEdit(c, 20, "x()"), null);
});

const files = {
  "src/core.ts": "import { h } from './helper';\nexport function core() {}\n",
  "src/helper.ts": "export function h() {}\n",
  "src/api.ts": "import {\n  core,\n} from './core';\nexport function api() {}\n",
  "src/ui.ts": "import { api } from './api';\nexport function ui() {}\n",
  "src/log.ts": "import { h } from './helper';\nexport function log() {}\n",
  "test/core.test.ts": "import { core } from '../src/core';\n",
};
const list = Object.entries(files).map(([path, content]) => ({ path, content }));
const all = new Set(Object.keys(files));
const graph = {
  openEnded: [],
  outlines: list.map((f) => outline(f.path, f.content)),
  edges: importGraph(list, all, new Map()),
  components: [["core", "src/core.ts"], ["helper", "src/helper.ts"], ["api", "src/api.ts"], ["ui", "src/ui.ts"], ["log", "src/log.ts"], ["tests", "test/core.test.ts"]].map(([id, file]) => ({ id, name: id, purpose: "", files: [file] })),
};

test("What breaks? follows the import graph, with import lines as evidence", () => {
  const pick = breaksCandidates(graph).find((c) => graph.outlines[c.target].path === "src/core.ts");
  assert.deepEqual(pick.options.map((o) => [o.id, o.affected]), [["api", true], ["helper", false], ["log", false], ["ui", true]]);
  const q = breaksQuestion(pick, graph.outlines, files, all, new Map());
  assert.ok(q.evidence.length === 2 && q.evidence.every((e) => checkEvidence(files, e)));
  assert.deepEqual(importStatement("src/api.ts", files["src/api.ts"], "src/core.ts", all, new Map()), { file: "src/api.ts", start: 1, end: 3, quote: "import {\n  core,\n} from './core';" });
  // A type-only import carries no behaviour, so that file is neither a right nor a wrong option.
  const typed = list.map((f) => (f.path === "src/log.ts" ? { ...f, content: "import type { X } from './core';\nexport function log() {}\n" } : f));
  const edges = importGraph(typed, all, new Map());
  assert.deepEqual(edges.filter((e) => e.types).map((e) => list[e.from].path), ["src/log.ts"]);
  assert.ok(!breaksCandidates({ ...graph, edges }).flatMap((c) => (graph.outlines[c.target].path === "src/core.ts" ? c.options : [])).some((o) => o.id === "log"));
  // log imports a file we never read, so it can't be promised to be unaffected.
  const gap = breaksCandidates({ ...graph, openEnded: [4] }).filter((c) => graph.outlines[c.target].path === "src/core.ts");
  assert.ok(!gap.flatMap((c) => c.options).some((o) => o.id === "log"));
  assert.equal(markBreaks(q.options, ["api", "ui"]), 2);
  assert.equal(markBreaks(q.options, ["api"]), 1);
  assert.equal(markBreaks(q.options, ["helper"]), 0);
  assert.equal(markBreaks(q.options, ["api", "helper", "log", "ui"]), 0, "ticking everything earns nothing");
  assert.match(seemsFromPicks(q.options, ["helper", "api"]), /reaches helper.*ui doesn't depend/);
});

test("marks an order, and never credits the one first shown", () => {
  assert.equal(markOrder([0, 1, 2, 3]), 2);
  assert.equal(markOrder([0, 2, 1, 3]), 1);
  assert.equal(markOrder([1, 0, 3, 2]), 0);
  for (let i = 0; i < 10; i++) assert.equal(markOrder(shuffle(i)), 0);
  const step = (start) => ({ text: "x", evidence: { file: "a", start, end: start, quote: "" } });
  const one = [{ file: "a", start: 1, lines: Array(20).fill("") }];
  assert.ok(stepsInOrder([step(2), step(5)], one));
  assert.ok(!stepsInOrder([step(5), step(2)], one));
});

test("finds Python functions that could run alone, at their real line numbers", () => {
  const py = `import os
import re
from collections import deque

LIMIT = 3


def clean(name: str, size: int = 2) -> str:
    if len(name) > LIMIT:
        return re.sub("a", "b", name)[:size]

    return name


def calls(name):
    if name:
        return helper(name)
    return name


def reads(path):
    if path:
        return open(path)
    return None


class A:
    def m(self):
        return 1
`;
  const found = pythonFunctions("a.py", py, outline("a.py", py));
  assert.deepEqual(found.map((f) => f.name), ["clean"]);
  const rows = found[0].source.split("\n");
  assert.equal(rows[7], "def clean(name: str, size: int = 2) -> str:");
  assert.deepEqual([rows[0], rows[1], rows[2], rows[4]], ["", "import re", "", "LIMIT = 3"]);
  assert.ok(found[0].inputs.every((i) => i.startsWith('"')));
});

test("colours components and picks the file to reread", () => {
  const evidence = [{ file: "src/a b.ts", start: 3, end: 5, quote: "" }];
  const answer = (component, mark, extra = {}) => ({ question: { type: "why", component, evidence }, skipped: false, mark, ...extra });
  const parts = ["a", "b", "c", "d"].map((id) => ({ id, name: id, purpose: "", files: [] }));
  assert.deepEqual(componentStatus(parts, [answer("a", 2), answer("b", 1), answer("c", 0), answer("d", null)]), { a: "proven", b: "shaky", c: "gap", d: "untested" });
  assert.equal(componentStatus(parts, [{ question: { type: "run", component: "a", evidence }, mark: null, attempt: { correct: true, reasoning: 0 } }]).a, "shaky");
  assert.equal(rereadFirst([answer("a", 2)]), null);
  assert.equal(rereadFirst([answer("a", 1), answer("b", 0)]).file, "src/a b.ts");
  assert.equal(githubLink("o/r", "abc", evidence[0]), "https://github.com/o/r/blob/abc/src/a%20b.ts#L3-L5");
});
