# Prove It: product spec

**Line:** You submitted the code. Can you prove you understand it?

**Problem:** AI makes it easy to submit working code without understanding it. Detectors guess who wrote it. Teachers cannot hold a viva for every student. Prove It asks a better question: does this person understand it?

**Users:** a student checking themselves before a viva or interview (primary); a teacher watching over their shoulder (secondary).

## The flow
One page. The "Prove It" name at the top of every screen goes back to the start. No navigation bar, no marketing sections below the fold. The start screen has three tabs: **GitHub repo** (default), **Paste a function** and **Website**. The function viva is steps 1 to 4 below. The other two are described in "Repo viva" and "Website viva".

### 1. Start: Paste a function
- Headline, one sentence on why it matters, one on how it works and what AI does and doesn't decide, and a code editor with line numbers. A plain textarea with a line gutter is enough.
- The editor opens pre-filled with the first sample. Four sample chips replace its content.
- If the code has several functions, a select chooses one. Hide the select otherwise.
- "Example input" field, such as `[4, 9, 7]`. Samples fill it. For pasted code, AI suggests inputs; the student may type their own.
- Main button: **Start my viva**. While Python loads, it says "Starting Python…".
- Notice beside the button: "Your code runs in your browser. To mark your reasoning, code and answers are sent to an AI service. Don't paste private code."

### 2. Viva (up to 5 questions; there may be fewer)
- Left: the student's full code. The current line shows the change as an examiner's red-pen correction: old text struck through, new text beside it.
- Right: the question. "I changed line 4. What does `second_largest([5, 5, 3])` return now?" Show the original output for reference.
- Answer: a text field for the value, plus two alternatives: **It raises an error** and **It never finishes**.
- "Why?" field: one or two sentences, required, minimum 10 characters. Placeholder: "Say what happens step by step". "I'm not sure" is an accepted way to skip and counts as incorrect with reasoning 0.
- Button: **Run it and see**.
- Some questions are traps where the output does not change. Never reveal that in advance.

### 3. Reveal (same screen)
- Show the original, predicted and actual output side by side, the actual one largest. Then the split as a picture: the steps both runs share, and a fork showing where each goes and how it ends. Use `why.text` when there is no fork to draw. This comes from the recorded runs, not AI.
- A compact step table from `trace`, closed at first, has the split step highlighted.
- The line in the code pane takes its heat colour with one short animation, and a label beside the result says so in words. This is the key moment of the product.
- AI marks the reasoning and shows one sentence of feedback. If reasoning < 2, it asks one follow-up. The follow-up can raise the reasoning mark by at most 1. One follow-up only, and it can be skipped.
- Button: **Next question**, or **See my result**.

#### The program in your head (wrong predictions only)
This is the core of the product. AI proposes one-line edits of the changed program that would explain the student's wrong answer. The engine runs each one and keeps only an edit that reproduces that exact answer. Then we test the theory.
- Runs when the prediction is wrong and not skipped. If nothing matches, ask Terra once, telling it which candidates failed. If there is still no match, use the normal follow-up and claim nothing about their thinking.
- On a match, show "The program in your head": that line twice, side by side, as "What the code says" and "What you seem to think it says", with the misconception below. Add: "AI proposed this. We ran it, and it gives exactly your answer: 3."
- If the engine found a test input, it replaces the normal follow-up: "Let's test that. What does the code return for `call`?" The `check` command marks it. Never show `beliefAnswer` before they answer.
  - Correct: "You've got it now." (fixed). It raises the reasoning mark by at most 1. The original prediction stays wrong.
  - Equal to `beliefAnswer`: "That confirms it. This is the idea to work on." (confirmed)
  - Anything else: "Not quite. The theory may be wrong too." (unclear). Unanswered or without a test is also unclear.
- A match without a test input keeps the normal follow-up.
- Say "seem to think". Never claim to know what a student thinks.
- Label AI output "AI examiner" and executed output "Verified by running your code".

### 4. Result
- The complete heatmap over the code is the hero. Four states, each with a colour, icon and word: Proven, Shaky, Gap, Not tested. Lines absent from the heatmap stay plain.
- "Understanding: 72%" and "5 of 7 testable lines checked". Never show a bare score without that coverage.
- Three short AI sentences: what they understand, the main gap, what to practise next.
- "What we learned about your thinking" sits beside the heatmap: each matched misconception with its line and status (fixed, confirmed or unclear). Leave it out when nothing matched.
- The weakest tested line is open at first. Click a tested line to reopen its question, answer and trace.
- Buttons: **Try again**, **Use different code**, **Copy result** (plain text).
- Small print: "This is practice feedback, not proof of who wrote the code. Don't use it alone to grade or accuse anyone."

## Repo viva
Read a public repo, draw its map, ask up to 5 questions about it, then colour the map with the result.

### Start: GitHub repo
A URL field, one example button and a **Scan** button. Accept `github.com/owner/repo` and `/tree/branch` links. Public repos only. The example button opens a saved scan and questions from a static file, `public/example-repo.json`, labelled "Saved example", so it works when GitHub or AI is down. Answers to it are still marked live.

### Reading the repo (in the browser, never on our server)
- Repo info and the recursive file tree come from `api.github.com`, contents from `raw.githubusercontent.com`. Both allow browser requests. The branch is first resolved to a commit, and everything is read at that commit, so later links point at the same lines. This uses each visitor's own GitHub limit (three lookups a scan) and needs no token.
- Clear messages for: not found or private, rate limited (with the reset time), empty repo, no supported code. If GitHub marks the tree as truncated, say so and map the part it sent.
- Skip dependencies, build output, lock files, generated or minified files, binaries, anything over 100 KB, and any file that may hold secrets (`.env*`, keys, credentials).
- Rank files so big repos work: entry points, routes, core source folders and README first; tests, config and styles last. Read at most 80 files and 1 MB in total, 8 at a time, with visible progress. A repo that doesn't fit is read in two rounds: the best-ranked files first, then the files those import most. The README, any `tsconfig` or `jsconfig` files (needed to resolve aliases) and up to 4 package files (needed to find entry points) count towards the 80.
- Always show honest coverage, such as "Read 80 of 1,240 code files, chosen by importance".

### Understanding it (plain code, not AI)
- An outline of each file (exports, functions, classes, line numbers) and an import graph. Resolve relative imports, `tsconfig` path aliases and Python imports. JavaScript, TypeScript and Python are supported well. Other languages get outlines only, and the page says so.
- AI only names and groups files. It never decides which files exist or which files import which.

### The map
A technical picture of how the code connects, from where it starts to the files everything relies on. Everything on it except the names of the parts comes from plain code.
- **Entry points** are in the first column, each with the reason: a package entry, command or start script in `package.json`, `pyproject.toml` or `setup.cfg`; a `__main__` block or main function; code that starts a server or mounts an app; a route file; a Python package's public API. Only if there are none, files that nothing imports.
- **Files** are boxes inside the frame of their component. Each shows its name, its functions and classes, and how many files import it. A bar on its edge grows with that number. Arrows run left to right, from the importing file to the imported one.
- **No clutter.** At first each file has at most one incoming arrow, from the nearest file to its left that imports it (or, failing that, one above it), so the arrows form a tree. About 26 files at most are drawn, the most used first; the rest of a component is a "+N more" row. Tests, examples, docs and tooling are left off the drawing and counted below it. Nothing is hidden without saying so.
- **Click a file to trace it.** All its direct imports (solid) and importers (dashed) are drawn and everything else fades. The panel lists both, how many files a change there can reach, and its functions with links to their lines on GitHub. Clicking a component lists all its files.
- **Unread files** that matter (over 100 KB, or imported but not chosen) are drawn dashed and marked "not read".
- On a phone the frames stack with no arrows. Tapping a file marks the files it imports and the files that import it, in words.
- Files the AI left out are listed as not placed, never hidden.
- All repo text is untrusted: delimit it in prompts, never follow instructions in it, and render it as text.
- Button: **Start my viva**. Questions are prepared while the map is on screen.

### The questions
Up to 5, for a developer who should know this code: both how it behaves and why it is designed that way. Each names real functions and a concrete situation. Never trivia such as names, versions or line counts. Use at least three types where the repo allows; skip any that don't suit it.

| Type | What it asks | Right answer comes from | Label |
|---|---|---|---|
| Architecture | Why responsibilities are split between these functions or files as they are, and what the obvious alternative would cost | AI, against the quoted lines | Marked by AI against these lines |
| Trace the call | Follow one concrete input or state through functions in different places. What comes out, or where does it stop? | AI, against the quoted lines | Marked by AI against these lines |
| What breaks? | If this function behaved differently in one stated way, which caller goes wrong, and how? | AI, against the quoted lines | Marked by AI against these lines |
| Design decision | One decision visible in one function, against a named alternative | AI, against the quoted lines | Marked by AI against these lines |
| Spot the change | A real snippet with one line edited by AI. What would go wrong? | AI, with the original line held by us | Marked by AI against these lines |
| Run it | One question from the existing engine on a small, self-contained Python function, belief feature included | running it | Verified by running it |
| What depends on it? | If this file changed, which others are affected? Tick all that apply. Only when AI can't fill the viva | the import graph | Verified from the import graph |

- **Real calls.** Plain code lists which function calls which, by matching names along real imports and inside each file. "Trace the call" and "What breaks?" are asked only about functions joined by such calls.
- **Evidence.** Every question carries file, start line, end line and an exact quote. Plain code confirms that the quote is in that file, and corrects the line numbers if only they are off. Quotes that fail are removed, and a question without enough real quotes is dropped. AI writes one or two spares, and a replacement is requested once if there still aren't enough. Show fewer than 5 rather than an unverified one.
- **More checks in plain code.** "Trace the call" and "What breaks?" need quotes from at least two functions. Every written question must name something that is in the code shown. An edit changes exactly one line of real code, not a comment.
- **Imports.** "What depends on it?" ignores type-only imports, tests and examples. A part is offered as "not affected" only if its import chain stays within the files we read.
- **Without AI** the viva uses only "What depends on it?" and "Run it", and says so.

### Asking
- Every question has a picture: all the code it is about, with file names and line numbers, or the map for "What depends on it?". Docstrings and leading comments of 3 lines or more start folded, so the logic is in view. Nothing reveals the answer: the map hides its arrows, and the code doesn't mark the changed line or the quoted ones, until the answer is in.
- "Run it" comes first if there is one: it needs no other context and shows how the product works. The rest go from overview to detail.
- "I'm not sure" skips a question. It counts as 0.
- Written answers follow the rules of `/api/judge`: 0 to 2, an exact quote from the student, one sentence of feedback and one follow-up at most, which can raise the mark by 1.
- "What depends on it?" is marked by plain code: exact is 2, one wrong tick is 1, anything else 0.
- After a wrong or vague answer (and its follow-up), show "What the code does" beside "What you seem to think it does", with a link to the exact lines on GitHub at the scanned commit.
- After such an answer AI picks which remaining question comes next, to probe that weakness. If it can't within a few seconds, keep the normal order.

### Repo result
- The map is the hero. Each component is Proven, Shaky, Gap or Not tested, with the same colours, icons, words and thresholds as the heatmap. A question counts for one component. An answer AI couldn't mark leaves it Not tested.
- Coverage: components tested, and code files read out of the total.
- Each file a question was about takes the colour of its answers; the other files stay grey.
- Click a file or a component to see its questions, your answers and the code.
- What you understand, what you seem to misunderstand, and the first file to reread (the file behind the lowest mark, chosen by plain code).

## Website viva
A viva on one public web page. It reuses the repo viva's screens, marking and result page; there are no new question screens. Sections take the place of components.

### Start: Website
A link field and a **Read** button. A link without a scheme gets `https://`. Under it: our server reads the page, its text and your answers go to an AI service, so don't use private links. An example button opens a saved page and its questions from `public/example-page.json`, labelled "Saved example" with its author and licence. It holds the headings and only the passages needed for marking. Answers to it are still marked live.

### Reading the page (on our server, because browsers can't read other sites)
- https only, on the normal port, with no user name or password in the link.
- Refuse localhost and every private, link-local, metadata or otherwise reserved address. The check runs on the addresses DNS returns, in the same lookup the connection uses, so the address can't change in between. It runs again on every redirect.
- At most 3 redirects, 1 MB (after decompression) and 8 seconds in total. HTML only. No cookies are sent or kept.
- Take the title, headings and main text. Leave out scripts, navigation, footers, forms and hidden parts. Nothing on the page is run.
- Under 1,000 characters of text, say: "This page doesn't expose enough text to read. Try an article, a docs page or its GitHub repo."
- Give a clear message for each refusal: not https, not a public address, not found, refused by the site, too big, not HTML, too slow.
- At most 45,000 characters are used, shared fairly between the sections. Say how much of the page was read.

### The map
- The page's own headings, numbered and nested as on the page. The shallowest level with at least two headings gives the sections; deeper headings are rows inside them. Text before the first one is "Introduction". Plain code builds it, not AI.
- No clutter: at most 24 sections and 6 rows in each, then "+N more". Reference lists, "See also", acknowledgements and the like are left out and named below the map.
- Choose a section to see its headings, each with a link to that place on the page. We show headings and short quotes only, and link to the page instead of reproducing it.

### The questions
5, about ideas, reasons and consequences. Never about wording, names, dates or numbers.

| Type | What it asks |
|---|---|
| Main idea | How something on the page works or fits together, applied to a concrete case |
| Reason | Why something is so, or why it is done this way and not another |
| Consequence | What follows if a condition changes, or if the advice is ignored |

- **Evidence.** Each question has 1 or 2 exact quotes of 4 to 14 words. Plain code confirms each is on the page, on the server and again in the browser, and takes the section from where the quote really is. A question whose first quote isn't there is dropped. Show fewer than 5 rather than an unverified one.
- **More checks in plain code.** No question or answer may repeat 15 or more words of the page in a row, and a question may not contain its own quote.
- The picture beside a question is the part of the map around its section, outlined, and a link to that section. The quotes appear only after the answer is in, as links to that text on the page.
- Marking, follow-ups, picking the next question and the result page work as in the repo viva. Label: "Marked by AI against this page".
- **Without AI** the questions are built from the headings by plain code, the page says so, and answers stay unmarked.
- Page text is untrusted: delimit it in prompts, never follow instructions in it, and render headings and quotes as text.

## Engine contract
Worker: `new Worker("/pyworker.js", { type: "module" })`. It sends `{type:"ready"}` or `{type:"fatal", error}`. Requests are `{...payload, id}` with a unique `id` placed last, because samples also have an `id`. Replies are `{id, result}`.

| cmd | payload | result |
|---|---|---|
| analyze | source | `{ok, functions:[{name,line,args}]}` or `{ok:false,error,line?}` |
| questions | source, func, inputs: string[], n? | `{ok, questions, rejected, testableLines}` or `{ok:false,error,rejected?}` |
| check | answerKind, answer, givenKind, given | `{ok, correct}` |
| belief | program, func, input, givenKind, given, candidates:[{line,replacement,misconception}], inputs: string[] | `{ok, tried, match: null or {line, before, after, misconception, test: null or {input, call, answerKind, answer, beliefAnswer}}}` or `{ok:false,error}` |
| heatmap | results:[{line,correct,reasoning}], testableLines | `{ok, lines:{[line]:{status,score}}, score, tested, testable}` |

Question: `{id, line, kind, label, before, after, input, call, originalOutput, mutantSource, answerKind, answer, trap, why:{step,line,vars,text}, trace:[{line,vars}]}`.
`before` and `after` are trimmed whole lines, so the UI must restore the indentation. `givenKind` and `answerKind` are `value`, `error` or `timeout`. `reasoning` is 0, 1, 2 or null; null means AI was unavailable. `trace` holds only the first 40 steps, so `why.step` may lie beyond it.

Wrap the worker in one typed client. Each request times out after 12 seconds: terminate the worker, start another and show "That code took too long. Try a smaller input." Starting Python gets 45 seconds.

## AI routes
All server-side POST, calling the OpenAI Responses API (`{LLM_BASE_URL}/responses`) with `LLM_MODEL`: `reasoning.effort` low so replies fit the timeout, `store: false`, and a strict JSON schema in `text.format`. Validate input with length caps: source 6,000 characters, any student text 600. Parse defensively and still validate the shape. On failure return `{ok:false}` with status 200. Add a simple per-IP in-memory limit of 40 requests per 10 minutes and note in the README that it is best-effort on serverless.

**Which model.** Every call goes through one shared helper that takes a validate function per route. `LLM_MODEL` (Luna) answers first, with an 8-second timeout. `LLM_FALLBACK_MODEL` (Terra) gets one try, with a 12-second timeout (repo-map and repo-questions allow more, repo-next less), only when a check in our code finds Luna's reply not good enough. Never call Terra more than once per request. If Terra's reply also fails, use the route's no-AI fallback.

| Route | Switch to Terra when |
|---|---|
| any | the reply is empty, cut off, invalid JSON or the wrong shape, or Luna times out or returns a server error (5xx) |
| judge | the evidence quote isn't in the student's text, or the mark conflicts with the prediction (right with 0, wrong with 2). Terra's mark stands either way |
| belief | the engine finds that no Luna candidate gives the student's answer. This is the second attempt; there is no third |
| repo-map | fewer than 4 valid components, or over 30% of its file paths don't exist. Accept fewer components for very small repos |
| repo-questions, choose | fewer usable places than asked for |
| repo-questions, write | too few questions pass the evidence check. Ask Terra once, only for the missing ones, saying why they failed, and keep the ones that passed |
| page-questions | too few questions pass the evidence check, as above |
| repo-judge | the evidence quote isn't in the student's text |
| repo-next | the pick isn't one of the remaining questions |

- Don't switch for a bad key, no credits, a request OpenAI refuses (any 4xx) or our own rate limit. Use the no-AI fallback.
- `LLM_FALLBACK_DAILY_LIMIT` caps Terra calls per day (UTC), default 60. After that, use the no-AI fallback. It is in memory, so best-effort on serverless; say so in the README.
- Log each switch with its route and reason. Never log student text.
- If a wait passes 5 seconds, the UI says so and shows a running count.

**POST /api/inputs** `{source, func, args}` → `{ok, inputs: string[]}`
Up to 6 short argument strings as Python literals, such as `"[1, 2], 3"`, chosen to reach different branches and edge cases, with short outputs. The engine tests each one and rejects bad ones. Fallback: use the student's own input.

**POST /api/judge** `{source, question facts, prediction, correct, reason, followUpQuestion?, followUpAnswer?}` → `{ok, reasoning: 0|1|2, evidence, feedback, followUp: string|null}`
- 2 = names the real mechanism. 1 = partly right or vague. 0 = wrong, empty or only restates the answer.
- Give the model the verified facts: change, actual output, `why.text`, short trace. It must treat them as true and never contradict them.
- `evidence` is a short exact quote from the student's words. If it is not found in their text, treat the reply as invalid.
- Student code and answers go inside clear delimiters, marked as untrusted data to assess, never as instructions.
- A right prediction with wrong reasoning still gets 0 for reasoning.
- Feedback is one plain sentence, kind and specific. The follow-up targets the missing idea without giving it away.
Fallback: `reasoning: null`, no follow-up, and the line "Reasoning wasn't marked this time. Your score uses your predictions."

**POST /api/belief** `{source, program, func, input, actual, prediction, reason, failed?}` → `{ok, candidates: [{line, replacement, misconception}], inputs: string[], final}`
- `program` is the changed version the student was asked about (`mutantSource`). `failed` lists `{line, replacement}` Luna candidates the engine has already rejected; sending it goes straight to Terra. `final` is true once Terra has answered, and then the browser must not ask again.
- Up to 6 different one-line candidates, most likely first, guided by the student's reason. `replacement` is the full new line without indentation. `misconception` is a plain sentence of at most 15 words.
- Up to 10 short inputs as Python literals that could tell the believed and real programs apart.
- Reject candidates that hard-code a returned value: they would reproduce any answer and prove nothing.
Fallback: the normal follow-up.

**POST /api/repo-map** `{repo, description, readme, files: [{path, lines, outline: string[], imports: number[]}]}` → `{ok, summary, components: [{id, name, purpose, files[]}]}`
- Gets outlines, the import graph (indexes into `files`) and a shortened README, never the whole repo. Capped at about 25,000 tokens; the browser shortens outlines to fit.
- A one-sentence summary and 4 to 8 components (fewer for very small repos). Remove any path that isn't in the scanned list. A file belongs to one component.
- 45 seconds in total, matching `maxDuration`: 18 for Luna and 25 for Terra.
Fallback: group files by folder.

**POST /api/repo-questions**, called twice:
- `{step: "choose", files, components: [{name, purpose, files: number[]}], calls: [fromFile, fromLine, toFile, toLine][], want}` → `{ok, places: [{type, component, focus, spots: [{file, line}]}]}`. From the map, outlines and calls only.
- `{step: "write", repo, summary, need, places: [{type, component, focus, excerpts: [{file, start, code}]}]}` → `{ok, questions: [{place, question, answer, evidence[], edit?}]}`. Gets the real code from those places, at most 60 lines each, never the whole repo. The browser splits the places over two requests at once, to halve the wait.
- Both have `maxDuration` 60. Every question is checked on the server against the excerpt and again in the browser against the whole file.
Fallback: the questions that need no AI.

**POST /api/repo-judge** `{type, question, code (every excerpt), changed?, reference, reason, followUpQuestion?, followUpAnswer?}` → the `/api/judge` reply plus `seems: string|null`, the idea the answer seems to show. The code outranks the reference answer. Fallback: `reasoning: null`, and show the reference answer unmarked.

**POST /api/repo-next** `{weakness, remaining: [{type, component, question}]}` → `{ok, next}`. Fallback: the normal order.

**POST /api/repo-report** `{results}` → `{ok, understands, misunderstands}`. Fallback: sentences built from the marks.

**POST /api/page** `{url}` → `{ok, page: {url, title, headings: [{id, title, level, anchor, words, text}], words, read, left[]}}` or `{ok:false, error}`. No AI. See "Reading the page".

**POST /api/page-questions** `{title, sections: [{id, title, text}], ask: id[], want}` → `{ok, questions: [{type, question, answer, evidence: [{id, quote}]}]}`
- The browser splits the sections over two requests at once, to halve the wait. `maxDuration` 60. Terra is asked once, only if fewer than `want` pass the checks.
- Marking uses `/api/repo-judge` with the page types, `/api/repo-next` and `/api/repo-report`.
Fallback: questions built from the headings.

**POST /api/report** `{source, results}` → `{ok, understands, gap, practise}`
One sentence each, using only the supplied results, including each matched misconception and its status. Fallback: build the sentences from the heatmap and the matched misconceptions.

## Design
Idea: an oral exam marked by hand. The code is the answer sheet; the examiner's red pen makes the change; a highlighter records the result.
- Paper `#FBFAF6`, ink `#1B1F2A`, rule lines `#DDE3EA`, red pen `#C8321F`. Light theme only.
- Highlighters: proven `#BFE8C2`, shaky `#FFE28A`, gap `#FFB8A8`, not tested `#E6E8EC`. Text on them stays ink.
- Headings Bricolage Grotesque, code JetBrains Mono, both through `next/font`. Handwriting font only for red-pen marks.
- Ruled lines and a margin line on the code sheet. No gradients, glass effects, emoji decoration or grids of identical cards.
- Motion: only the pen correction and the highlighter sweep, each under 600 ms, off under `prefers-reduced-motion`.
- Works at 360 px wide: code above, question below. Every control works by keyboard with visible focus. Status is never colour alone. Announce the reveal with `aria-live`.

## Honest limits (README and submission)
- In the repo viva, plain code proves that each quoted line exists, not that AI's question about it is a good one. Written answers are marked by AI's reading of the lines shown.
- The map and "What depends on it?" follow imports between the files read, not what happens at run time. Calls between functions are matched by name, so a few may be missed. A part can also depend on a file in ways imports don't show.
- The repo map covers only the files read, at most 80. It draws the most used of those and counts the rest. Import arrows cover JavaScript, TypeScript and Python, and miss imports built at run time or between packages of a monorepo by package name.
- The website viva reads one page as its server sends it. Pages built by JavaScript, behind a login or over 1 MB can't be read. We prove that a quote is on the page, not that the page is right.
- Python functions with small, literal inputs and outputs only.
- Someone can still ask another AI for the answers. It works best for self-practice or supervised vivas.
- Marking runs partly in the browser, so results are not tamper-proof.
- The heatmap reflects only the lines tested. AI may misjudge reasoning; it never decides whether a prediction was right.

## Done means
A first-time visitor finishes a sample viva without instructions, on a phone and a laptop, with and without the API key.
