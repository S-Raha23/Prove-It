"""Prove It engine: mutates a student's Python, runs both versions, and
derives ground truth from execution. Standard library only; runs in Pyodide.

The import/builtin limits here are guard rails, not a security sandbox. The
real isolation is the browser Web Worker, which the UI kills on a hang.
"""
import ast
import builtins
import contextlib
import copy
import io
import json
import math
import re
import sys
import time

FILENAME = "<student>"
MAX_STEPS = 10_000
MAX_TRACE = 400
MAX_SOURCE = 6_000
MAX_REPR = 60
ALLOWED_IMPORTS = {
    "math", "collections", "itertools", "functools", "heapq", "bisect",
    "string", "re", "typing", "operator",
}
BLOCKED_BUILTINS = {"open", "input", "eval", "exec", "compile", "breakpoint", "exit", "quit", "help"}


class StepLimit(BaseException):
    pass


# ---------- running code ----------

def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    if name.split(".")[0] not in ALLOWED_IMPORTS:
        raise ImportError(f"'{name}' is not available in Prove It")
    return builtins.__import__(name, globals, locals, fromlist, level)


def _safe_builtins():
    safe = {k: v for k, v in vars(builtins).items() if k not in BLOCKED_BUILTINS}
    safe["__import__"] = _safe_import
    return safe


def _plain(v):
    """Turn Counter/defaultdict/deque etc. into plain literals."""
    if isinstance(v, dict):
        return {_plain(k): _plain(x) for k, x in v.items()}
    if type(v).__name__ == "deque" or isinstance(v, list):
        return [_plain(x) for x in v]
    if isinstance(v, tuple):
        return tuple(_plain(x) for x in v)
    if isinstance(v, (set, frozenset)):
        return {_plain(x) for x in v}
    return v


def _short(v, n=80):
    try:
        s = repr(v)
    except Exception:
        s = f"<{type(v).__name__}>"
    return s if len(s) <= n else s[: n - 1] + "…"


def parse_args(text):
    """'[1, 2], 3' -> [[1, 2], 3]. Python literals only."""
    text = text.strip()
    return list(ast.literal_eval(f"({text},)")) if text else []


def run_code(source, func, args, record=False):
    """Returns {kind: value|error|timeout, output, steps, lines, trace}."""
    steps = 0
    lines = set()
    trace = []

    def tracer(frame, event, arg):
        nonlocal steps
        if frame.f_code.co_filename != FILENAME:
            return None
        if event == "line":
            steps += 1
            if steps > MAX_STEPS:
                raise StepLimit()
            if frame.f_code.co_name != "<module>":
                lines.add(frame.f_lineno)
                if record and len(trace) < MAX_TRACE:
                    trace.append({
                        "line": frame.f_lineno,
                        "vars": {k: _short(v) for k, v in frame.f_locals.items()
                                 if k != "self" and not k.startswith(".")},
                    })
        return tracer

    ns = {"__builtins__": _safe_builtins(), "__name__": "student"}
    old = sys.gettrace()
    try:
        code = compile(source, FILENAME, "exec")
        with contextlib.redirect_stdout(io.StringIO()):
            sys.settrace(tracer)
            try:
                exec(code, ns)
                if "." in func:
                    cls, method = func.split(".")
                    target = getattr(ns[cls](), method)
                else:
                    target = ns[func]
                value = _plain(target(*copy.deepcopy(args)))
            finally:
                sys.settrace(old)
        kind, output = "value", repr(value)
        try:
            if ast.literal_eval(output) != value:
                kind = "unsupported"
        except Exception:
            kind = "unsupported"
    except StepLimit:
        kind, output = "timeout", f"does not finish within {MAX_STEPS:,} steps"
    except Exception as e:
        kind, output = "error", type(e).__name__
    return {"kind": kind, "output": output, "steps": steps,
            "lines": sorted(lines), "trace": trace}


# ---------- reading code ----------

def analyze(source):
    source = source.replace("\r\n", "\n")
    if not source.strip():
        return {"ok": False, "error": "Paste a Python function first."}
    if len(source) > MAX_SOURCE:
        return {"ok": False, "error": f"Keep it under {MAX_SOURCE:,} characters."}
    try:
        tree = ast.parse(source)
    except SyntaxError as e:
        return {"ok": False, "error": f"Syntax error on line {e.lineno}: {e.msg}", "line": e.lineno}

    for node in ast.walk(tree):
        names = []
        if isinstance(node, ast.Import):
            names = [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            names = [node.module or ""]
        for n in names:
            if n.split(".")[0] not in ALLOWED_IMPORTS:
                return {"ok": False, "line": node.lineno,
                        "error": f"Line {node.lineno}: '{n}' is not supported. Use plain Python."}

    def describe(fn, prefix="", skip=0):
        return {"name": prefix + fn.name, "line": fn.lineno,
                "args": [a.arg for a in fn.args.posonlyargs + fn.args.args][skip:]}

    funcs = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            funcs.append(describe(node))
        elif isinstance(node, ast.ClassDef):
            funcs += [describe(m, node.name + ".", 1) for m in node.body
                      if isinstance(m, ast.FunctionDef) and not m.name.startswith("__")]
    if not funcs:
        return {"ok": False, "error": "No function found. Paste code containing a def."}
    return {"ok": True, "functions": funcs}


# ---------- mutations ----------

COMPARE = {ast.Lt: ("<", "<="), ast.LtE: ("<=", "<"), ast.Gt: (">", ">="),
           ast.GtE: (">=", ">"), ast.Eq: ("==", "!="), ast.NotEq: ("!=", "==")}
BINARY = {ast.Add: ("+", "-"), ast.Sub: ("-", "+"), ast.Mult: ("*", "+"),
          ast.FloorDiv: ("//", "%"), ast.Mod: ("%", "//")}
LABEL = {"compare": "Changed a comparison", "arithmetic": "Changed an arithmetic operator",
         "logic": "Swapped and / or", "constant": "Shifted a number by one",
         "boolean": "Flipped a boolean", "not": "Removed a not",
         "minmax": "Swapped min / max", "break": "Removed a break",
         "delete": "Removed a statement", "loop": "Skipped the first item"}


def mutants(source):
    raw = source.encode()
    starts = [0]
    for i, b in enumerate(raw):
        if b == 10:
            starts.append(i + 1)
    begin = lambda n: starts[n.lineno - 1] + n.col_offset
    end = lambda n: starts[n.end_lineno - 1] + n.end_col_offset
    tree = ast.parse(source)
    original_dump = ast.dump(tree)
    found, seen = [], set()

    def add(kind, a, b, new):
        key = (a, b, new)
        if key in seen:
            return
        seen.add(key)
        text = (raw[:a] + new.encode() + raw[b:]).decode()
        try:
            if ast.dump(ast.parse(text)) == original_dump:
                return
        except SyntaxError:
            return
        line = raw[:a].count(b"\n") + 1
        found.append({"kind": kind, "label": LABEL[kind], "line": line, "source": text,
                      "before": source.split("\n")[line - 1].strip(),
                      "after": text.split("\n")[line - 1].strip()})

    def swap_between(kind, left, right, old, new):
        a, b = end(left), begin(right)
        seg = raw[a:b].decode()
        if "#" in seg or "\n" in seg:
            return
        m = re.search(re.escape(old), seg)
        if m:
            a2 = a + len(seg[: m.start()].encode())
            add(kind, a2, a2 + len(old.encode()), new)

    def visit(node):
        if isinstance(node, ast.JoinedStr):
            return
        if isinstance(node, ast.Compare):
            for l, op, r in zip([node.left] + node.comparators, node.ops, node.comparators):
                if type(op) in COMPARE:
                    swap_between("compare", l, r, *COMPARE[type(op)])
        elif isinstance(node, ast.BinOp) and type(node.op) in BINARY:
            swap_between("arithmetic", node.left, node.right, *BINARY[type(node.op)])
        elif isinstance(node, ast.AugAssign) and type(node.op) in BINARY:
            o, n = BINARY[type(node.op)]
            swap_between("arithmetic", node.target, node.value, o + "=", n + "=")
        elif isinstance(node, ast.BoolOp) and len(node.values) == 2:
            pair = ("and", "or") if isinstance(node.op, ast.And) else ("or", "and")
            swap_between("logic", *node.values, *pair)
        elif isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.Not):
            add("not", begin(node), begin(node.operand), "")
        elif isinstance(node, ast.Constant):
            if isinstance(node.value, bool):
                add("boolean", begin(node), end(node), str(not node.value))
            elif isinstance(node.value, int):
                add("constant", begin(node), end(node), str(node.value + 1))
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ("min", "max"):
            add("minmax", begin(node.func), end(node.func), "max" if node.func.id == "min" else "min")
        elif isinstance(node, ast.Break):
            add("break", begin(node), end(node), "pass")
        elif isinstance(node, ast.For) and isinstance(node.iter, ast.Name):
            add("loop", end(node.iter), end(node.iter), "[1:]")
        # Remove a one-line assignment or call, only inside a loop or branch, so
        # we never delete the line that first creates a variable.
        if isinstance(node, (ast.For, ast.While, ast.If)):
            for stmt in node.body + node.orelse:
                if stmt.lineno == stmt.end_lineno and (
                    isinstance(stmt, (ast.Assign, ast.AugAssign))
                    or isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Call)):
                    add("delete", begin(stmt), end(stmt), "pass")
        for child in ast.iter_child_nodes(node):
            visit(child)

    def visit_function(fn):
        for stmt in fn.body:  # body only: never touch defaults or annotations
            visit(stmt)

    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            visit_function(node)
        elif isinstance(node, ast.ClassDef):
            for m in node.body:
                if isinstance(m, ast.FunctionDef):
                    visit_function(m)
    return found


# ---------- questions ----------

def _same(a, b):
    return a["kind"] == b["kind"] and (a["output"] == b["output"] or (
        a["kind"] == "value" and ast.literal_eval(a["output"]) == ast.literal_eval(b["output"])))


def divergence(orig, mut):
    """First moment the two recorded runs differ, in plain words."""
    a, b = orig["trace"], mut["trace"]
    for i, (x, y) in enumerate(zip(a, b)):
        changed = [{"name": k, "original": x["vars"].get(k, "not set"), "mutant": y["vars"].get(k, "not set")}
                   for k in sorted(set(x["vars"]) | set(y["vars"])) if x["vars"].get(k) != y["vars"].get(k)]
        if changed:
            c = changed[0]
            return {"step": i + 1, "line": y["line"], "vars": changed,
                    "text": f"The runs match until step {i + 1}. Then {c['name']} is {c['original']} "
                            f"in the original but {c['mutant']} in the changed version."}
        if x["line"] != y["line"]:
            return {"step": i + 1, "line": y["line"], "vars": [],
                    "text": f"The runs match until step {i + 1}. Then the original goes to line {x['line']} "
                            f"but the changed version goes to line {y['line']}."}
    if len(a) != len(b):
        return {"step": min(len(a), len(b)) + 1, "line": (a or b)[-1]["line"], "vars": [],
                "text": "The runs match at first, but one version keeps going after the other has stopped."}
    if _same(orig, mut):
        return {"step": None, "line": None, "vars": [],
                "text": "For this input, both versions take exactly the same path, so the change has no effect."}
    return {"step": len(a), "line": a[-1]["line"] if a else None, "vars": [],
            "text": "The runs match right up to the last line, where the change alters the result."}


def make_questions(source, func, inputs, n=5, budget=6.0):
    """inputs: list of argument strings such as '[1, 3, 5], 3'."""
    source = source.replace("\r\n", "\n")
    began = time.perf_counter()
    good, rejected = [], []
    for text in inputs[:6]:
        try:
            args = parse_args(text)
        except Exception:
            rejected.append({"input": text, "reason": "not valid Python literals"})
            continue
        base = run_code(source, func, args)
        if base["kind"] != "value":
            rejected.append({"input": text, "reason": base["output"] if base["kind"] != "unsupported"
                             else "returns something that cannot be typed as an answer"})
        elif base["output"] == "None":
            rejected.append({"input": text, "reason": "returns None; use a function that returns a value"})
        elif len(base["output"]) > MAX_REPR:
            rejected.append({"input": text, "reason": "output is too long to predict"})
        else:
            good.append((text, args, base))
    if not good:
        return {"ok": False, "error": "No usable input. Try a small example.", "rejected": rejected}

    changed, traps = [], []
    for m in mutants(source)[:80]:
        if time.perf_counter() - began > budget:
            break
        diff, same = [], []
        for text, args, base in good:
            r = run_code(m["source"], func, args)
            if r["kind"] == "unsupported" or (r["kind"] == "value" and len(r["output"]) > MAX_REPR):
                continue
            if _same(base, r):
                if m["line"] in r["lines"]:
                    same.append((text, args, base, r))
            else:
                diff.append((text, args, base, r))
        if diff:
            diff.sort(key=lambda d: (d[3]["kind"] != "value", d[3]["steps"]))
            changed.append((m, diff[0]))
            if same:
                same.sort(key=lambda d: d[3]["steps"])
                traps.append((m, same[0]))

    picked, used_lines, used_kinds, odd = [], set(), set(), 0
    want = n - 1 if traps and n >= 4 else n

    def take(pool, limit, new_line):
        nonlocal odd
        for item in pool:
            m, d = item
            if len(picked) >= limit or item in picked:
                continue
            if new_line and m["line"] in used_lines:
                continue
            if d[3]["kind"] != "value":
                if odd >= 1:
                    continue
                odd += 1
            picked.append(item)
            used_lines.add(m["line"])
            used_kinds.add(m["kind"])

    values_first = sorted(changed, key=lambda c: (c[1][3]["kind"] != "value", c[0]["kind"] == "constant"))
    take(values_first, want, True)
    take(values_first, want, False)
    picked.sort(key=lambda c: c[1][3]["steps"])
    if traps and n >= 4 and picked:
        used = {p[0]["source"] for p in picked}
        spare = [t for t in traps if t[0]["source"] not in used]
        spare.sort(key=lambda t: t[0]["line"] in used_lines)
        if spare:
            picked.insert(len(picked) // 2 + 1, spare[0])
    if not picked:
        return {"ok": False, "error": "No interesting change found. Try another input or function.",
                "rejected": rejected}

    questions = []
    for i, (m, (text, args, _, _)) in enumerate(picked):
        o = run_code(source, func, args, record=True)
        r = run_code(m["source"], func, args, record=True)
        questions.append({
            "id": i + 1, "line": m["line"], "kind": m["kind"], "label": m["label"],
            "before": m["before"], "after": m["after"], "input": text,
            "call": f"{func.split('.')[-1]}({text})", "originalOutput": o["output"],
            "mutantSource": m["source"], "answerKind": r["kind"], "answer": r["output"],
            "trap": _same(o, r), "why": divergence(o, r),
            "trace": r["trace"][:40],
        })
    return {"ok": True, "questions": questions, "rejected": rejected,
            "testableLines": sorted({m["line"] for m, _ in changed})}


# ---------- marking ----------

def _lenient(v):
    if isinstance(v, (list, tuple)):
        return [_lenient(x) for x in v]
    return v


def _equal(a, b):
    a, b = _lenient(a), _lenient(b)
    if isinstance(a, bool) != isinstance(b, bool):
        return False
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return math.isclose(a, b, rel_tol=1e-6, abs_tol=1e-9)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_equal(x, y) for x, y in zip(a, b))
    return a == b


def check_answer(answer_kind, answer, given_kind, given=""):
    """given_kind: value | error | timeout. For errors any error type is accepted."""
    endless = answer_kind == "timeout" or answer == "RecursionError"
    if given_kind == "timeout":
        return endless
    if given_kind == "error":
        return answer_kind == "error"
    if answer_kind != "value":
        return False
    expected = ast.literal_eval(answer)
    text = given.strip()
    if isinstance(expected, str) and text.strip("\"'") == expected:
        return True
    text = {"true": "True", "false": "False", "null": "None", "none": "None"}.get(text.lower(), text)
    try:
        return _equal(expected, ast.literal_eval(text))
    except Exception:
        return False


def heatmap(results, testable_lines):
    """results: [{line, correct, reasoning: 0|1|2|null}]. null = AI was unavailable."""
    by_line = {}
    for r in results:
        base = 1.0 if r["correct"] else 0.0
        score = base if r.get("reasoning") is None else 0.6 * base + 0.2 * r["reasoning"]
        by_line.setdefault(r["line"], []).append(score)
    lines = {}
    for line in testable_lines:
        if line not in by_line:
            lines[line] = {"status": "untested", "score": None}
            continue
    for line, s in by_line.items():
        avg = sum(s) / len(s)
        lines[line] = {"status": "proven" if avg >= 0.75 else "shaky" if avg >= 0.35 else "gap",
                       "score": round(avg * 100)}
    allscores = [x for s in by_line.values() for x in s]
    return {"lines": {str(k): lines[k] for k in sorted(lines)},
            "score": round(100 * sum(allscores) / len(allscores)) if allscores else 0,
            "tested": len(by_line), "testable": len(set(testable_lines) | set(by_line))}


# ---------- the program in the student's head ----------

def find_belief(program, func, input_text, given_kind, given, candidates, inputs):
    """AI proposes one-line edits that might explain a wrong prediction. Keep the
    first one that, when run, really produces the student's answer. Then find an
    input where that believed program and the real one disagree, to test it.

    candidates: [{line, replacement, misconception}] from the AI (untrusted).
    """
    program = program.replace("\r\n", "\n")
    rows = program.split("\n")
    args = parse_args(input_text)
    actual = run_code(program, func, args)
    if check_answer(actual["kind"], actual["output"], given_kind, given):
        return {"ok": True, "match": None, "tried": 0}
    tree = ast.dump(ast.parse(program))
    tried = 0
    for c in candidates[:6]:
        try:
            i = int(c["line"]) - 1
            text = str(c["replacement"]).strip()
            if not 0 <= i < len(rows) or not text or "\n" in text or len(text) > 200:
                continue
            old = rows[i]
            indent = old[: len(old) - len(old.lstrip())]
            source = "\n".join(rows[:i] + [indent + text] + rows[i + 1:])
            if not analyze(source)["ok"] or ast.dump(ast.parse(source)) == tree:
                continue
        except (KeyError, TypeError, ValueError, SyntaxError):
            continue
        tried += 1
        believed = run_code(source, func, args)
        if believed["kind"] == "unsupported" or not check_answer(
                believed["kind"], believed["output"], given_kind, given):
            continue
        test = None
        for other in inputs[:12]:
            if other.strip() == input_text.strip():
                continue
            try:
                other_args = parse_args(other)
            except Exception:
                continue
            a, b = run_code(program, func, other_args), run_code(source, func, other_args)
            if a["kind"] == "value" and b["kind"] == "value" and not _same(a, b) \
                    and a["output"] != "None" and max(len(a["output"]), len(b["output"])) <= MAX_REPR:
                test = {"input": other, "call": f"{func.split('.')[-1]}({other})",
                        "answerKind": "value", "answer": a["output"], "beliefAnswer": b["output"]}
                break
        return {"ok": True, "tried": tried, "match": {
            "line": i + 1, "before": old.strip(), "after": text,
            "misconception": str(c.get("misconception", ""))[:200], "test": test}}
    return {"ok": True, "match": None, "tried": tried}


def handle(payload):
    """Single JSON-in, JSON-out entry point used by the Web Worker."""
    try:
        p = json.loads(payload)
        cmd = p["cmd"]
        if cmd == "analyze":
            out = analyze(p["source"])
        elif cmd == "questions":
            out = make_questions(p["source"], p["func"], p["inputs"], p.get("n", 5))
        elif cmd == "check":
            out = {"ok": True, "correct": check_answer(p["answerKind"], p["answer"], p["givenKind"], p.get("given", ""))}
        elif cmd == "belief":
            out = find_belief(p["program"], p["func"], p["input"], p["givenKind"], p.get("given", ""),
                              p["candidates"], p["inputs"])
        elif cmd == "heatmap":
            out = {"ok": True, **heatmap(p["results"], p["testableLines"])}
        else:
            out = {"ok": False, "error": f"Unknown command {cmd}"}
    except Exception as e:
        out = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    return json.dumps(out)