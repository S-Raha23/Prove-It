"""Run from the project root: python -m unittest tests/test_engine.py"""
import ast, json, pathlib, sys, unittest
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "public" / "py"))
import engine as e

SAMPLES = json.loads((ROOT / "public" / "samples.json").read_text())


class EngineTest(unittest.TestCase):
    def test_samples_answers_match_plain_execution(self):
        for s in SAMPLES:
            out = e.make_questions(s["source"], s["func"], s["inputs"])
            self.assertTrue(out["ok"], s["id"])
            self.assertEqual(len(out["questions"]), 5, s["id"])
            for q in out["questions"]:
                if q["answerKind"] == "timeout":
                    continue
                ns = {}
                exec(q["mutantSource"], ns)  # independent of run_code
                try:
                    got = ns[s["func"]](*e.parse_args(q["input"]))
                    self.assertEqual(got, ast.literal_eval(q["answer"]))
                except AssertionError:
                    raise
                except Exception as err:
                    self.assertEqual(type(err).__name__, q["answer"])
                self.assertEqual(q["trap"], q["answer"] == q["originalOutput"])
                self.assertNotEqual(q["before"], q["after"])

    def test_infinite_loop_and_recursion(self):
        self.assertEqual(e.run_code("def f():\n while True: pass", "f", [])["kind"], "timeout")
        r = e.run_code("def f(n):\n return f(n+1)", "f", [0])
        self.assertTrue(e.check_answer(r["kind"], r["output"], "timeout"))

    def test_bad_code(self):
        for src in ("", "def f(:", "x = 1", "import os\ndef f(): return 1", "a" * 7000):
            self.assertFalse(e.analyze(src)["ok"])
        self.assertEqual(e.run_code("def f(): return open('x')", "f", [])["kind"], "error")

    def test_class_solution_unicode_and_no_input_mutation(self):
        src = "class Solution:\n    def f(self, a):\n        s = 'é'; a.append(1)\n        return len(a) + 1\n"
        self.assertEqual(e.analyze(src)["functions"][0], {"name": "Solution.f", "line": 2, "args": ["a"]})
        out = e.make_questions(src, "Solution.f", ["[1]"])
        self.assertTrue(out["ok"])
        self.assertTrue(all(q["originalOutput"] == "3" for q in out["questions"]))

    def test_marking(self):
        c = e.check_answer
        self.assertTrue(c("value", "[1, 2]", "value", "[1,2]"))
        self.assertTrue(c("value", "(1, 2)", "value", "[1, 2]"))
        self.assertTrue(c("value", "True", "value", "true"))
        self.assertTrue(c("value", "'ab'", "value", "ab"))
        self.assertFalse(c("value", "1", "value", "True"))
        self.assertFalse(c("value", "1", "value", "rubbish("))
        self.assertTrue(c("error", "IndexError", "error"))
        self.assertFalse(c("error", "IndexError", "value", "3"))

    def test_heatmap(self):
        h = e.heatmap([{"line": 2, "correct": True, "reasoning": 2}, {"line": 3, "correct": False, "reasoning": 0},
                       {"line": 4, "correct": True, "reasoning": 0}], [2, 3, 4, 5])
        self.assertEqual([h["lines"][k]["status"] for k in "2345"], ["proven", "gap", "shaky", "untested"])
        self.assertEqual((h["tested"], h["testable"]), (3, 4))

    def test_handle_never_raises(self):
        for bad in ("{", "{}", '{"cmd":"x"}'):
            self.assertFalse(json.loads(e.handle(bad))["ok"])


if __name__ == "__main__":
    unittest.main()
