<div align="center">

# Prove It

### You submitted the code. Can you prove you understand it?

Prove It changes your code, asks you to predict what happens, then **runs it to find out**.<br>
It gives you a short viva on a Python function, a whole GitHub repo or a web page, and maps what you really understand.

**[Open the live app →](https://prove-it-teal.vercel.app)**

![Next.js](https://img.shields.io/badge/Next.js-16-1b1f2a?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-1b1f2a?logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-in_the_browser-1b1f2a?logo=python&logoColor=white)
![Pyodide](https://img.shields.io/badge/Pyodide-WebAssembly-1b1f2a?logo=webassembly&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-1b1f2a?logo=tailwindcss&logoColor=white)

<img src="docs/images/reveal.png" alt="A wrong prediction: the student said 3, the changed code returns 5, and the picture shows the step where the two versions split" width="900">

</div>

## Contents

[The idea](#the-idea) · [Three kinds of viva](#three-kinds-of-viva) · [How a question works](#how-a-question-works) · [The program in your head](#the-program-in-your-head) · [Scoring](#scoring) · [Architecture](#architecture) · [Who decides what](#who-decides-what) · [Repo viva](#inside-the-repo-viva) · [Website viva](#inside-the-website-viva) · [Safety and privacy](#safety-and-privacy) · [Run it yourself](#run-it-yourself) · [Project structure](#project-structure) · [Limits](#limits)

## The idea

AI makes it easy to submit code that works without understanding it. Detectors try to guess **who wrote it**. Prove It asks a better question: **does this person understand it?**

A viva answers that well, but a teacher can't hold one for every student. So Prove It borrows from **mutation testing**. Normally you change code slightly to see whether the *tests* notice. Here, the code changes to see whether the *programmer* notices.

> **One rule shapes the whole project:** AI never decides whether a prediction is right. Running the code does.

## Three kinds of viva

| | You give it | It asks | You get |
|---|---|---|---|
| **Python function** | Code, or a built-in sample | What does this return after a small change, and why? | Your code, coloured line by line |
| **GitHub repo** | A public repo link | Why is it designed this way? What flows where? What breaks? | A map of the repo, coloured by what you proved |
| **Website** | A public page link | Why is this so? What follows if it changes? | The page's outline, coloured section by section |

Each viva has up to five questions. The repo and website tabs also have a saved example, so you can try them straight away.

## How a question works

```mermaid
flowchart LR
    A[Your function] --> B[Make small changes<br>to its syntax tree]
    B --> C[Run both versions]
    C --> D{Is the result<br>checkable?}
    D -- no --> X[Throw it away]
    D -- yes --> E[Ask: what does<br>it return now?]
    E --> F[You predict<br>and explain]
    F --> G[Compare with<br>the real run]
    G --> H[Show the step where<br>the versions split]
```

1. **Change.** The engine edits the function using Python's `ast` module, so every change is valid code.
2. **Run.** It runs the original and the changed version, recording each step.
3. **Ask.** You predict the new result: a value, an error, or "it never finishes". You also say why.
4. **Reveal.** You see the original, your answer and the actual result, with the exact step where the two runs part ways.

<details>
<summary><b>What kinds of change can it make?</b></summary>
<br>

| Change | Example |
|---|---|
| Comparison | `>` becomes `>=` |
| Arithmetic | `+` becomes `-` |
| Logic | `and` becomes `or` |
| Negation | `not` is removed |
| Number | `1` becomes `2` |
| Boolean | `True` becomes `False` |
| Min and max | `min` becomes `max` |
| Loop | the first item is skipped |
| Break | `break` becomes `pass` |
| Deletion | an assignment or call inside a loop or branch becomes `pass` |

Some questions are **traps**: the change makes no difference to the output. You aren't told in advance.

</details>

## The program in your head

A wrong answer is often a right answer to a *different* program: the one you thought you were reading. Prove It tries to find it.

<div align="center">
<img src="docs/images/program-in-your-head.png" alt="The line the code contains beside the line the student seems to have read, with a note that running the second one gives exactly the student's answer" width="620">
</div>

```mermaid
sequenceDiagram
    actor You
    participant App
    participant AI
    participant Python as Python engine
    You->>App: Predict 3 (the code returns 5)
    App->>AI: What one-line misreading could explain this?
    AI-->>App: Up to 6 possible edits
    App->>Python: Run each one
    Python-->>App: Keep only an edit that returns exactly 3
    App->>You: "You seem to think it says n > first"
    App->>You: Test it with a new input, if one tells them apart
```

Let $P$ be the changed program, $x$ the input and $y$ your wrong answer. An edit $e$ is kept only if

```math
e(P)(x) = y \quad\text{where}\quad y \neq P(x)
```

To test the theory, the engine looks for an input $x'$ on which the two programs disagree:

```math
e(P)(x') \neq P(x')
```

If nothing reproduces your answer, the app makes no claim about your thinking.

## Scoring

<div align="center">
<img src="docs/images/function-result.png" alt="The result page: each tested line is marked Proven or Gap, beside what the app learned about the student's thinking" width="820">
</div>

Each answer combines the prediction $c \in \lbrace 0, 1 \rbrace$, decided by running the code, with the reasoning mark $r \in \lbrace 0, 1, 2 \rbrace$, given by AI:

```math
s = 0.6c + 0.2r
```

| Status | Score | Meaning |
|---|---|---|
| **Proven** | 0.75 or more | You predicted it and could explain it |
| **Shaky** | 0.35 to 0.75 | You had one without the other |
| **Gap** | below 0.35 | This is what to revise |
| **Not tested** | none | No question covered it |

A lucky guess with no real reasoning scores 0.6, so it stays **Shaky**. If AI is unavailable, the prediction alone decides the score. The overall figure is always shown with how many lines were checked.

Repo and website answers are marked from 0 to 2 and use the same colours and words.

## Architecture

```mermaid
flowchart TB
    subgraph Browser
        UI[React interface]
        W[Web Worker<br>Pyodide + engine.py]
        R[Repo reader<br>outlines, imports, map]
        UI <--> W
        UI <--> R
    end
    subgraph Server[Next.js server routes]
        AR[AI routes<br>check every reply]
        PR[Page reader<br>safe fetch]
    end
    R -->|public files| GH[(GitHub)]
    UI --> AR
    UI --> PR
    AR --> OA[(OpenAI Responses API)]
    PR --> WEB[(Public web page)]
```

- **Python runs in your browser.** The engine is loaded by Pyodide in a Web Worker. It stops after 10,000 steps, and a run that hangs is shut down and restarted.
- **Repos are read in your browser** too, straight from GitHub, at one fixed commit so that links point to the right lines.
- **The server does two jobs:** it keeps the API key private, and it reads web pages, which browsers can't do across sites.

### Two models, used carefully

A cheaper model answers first. A stronger one is asked **once at most**, and only when a check in the code rejects the first reply, for example because a quote doesn't exist. If both fail, the app falls back to a version that needs no AI.

## Who decides what

Every answer on screen says how it was decided.

| Decision | Made by |
|---|---|
| Is the prediction right? | Running the code |
| Where do the two versions split? | The recorded runs |
| Does this theory explain the wrong answer? | Running it |
| Which files import which? | Plain code |
| Does the quoted code or text really exist? | Plain code |
| Is the explanation good? | AI, which must quote your words |
| What are the parts of this repo called? | AI |

### Without an API key

| Part | Still works? |
|---|---|
| Function predictions, reveal and heatmap | Yes |
| Repo map | Yes, grouped by folder |
| Repo questions | Only those about imports, and "Run it" on Python code |
| Website questions | Yes, general ones built from the headings |
| Marks for written explanations | No, shown as "Not marked" |

## Inside the repo viva

<div align="center">
<img src="docs/images/repo-map.png" alt="A map of the pallets/click repo with one file selected, showing what it imports and what imports it" width="900">
</div>

**The map** starts at the entry points on the left and runs to the files everything relies on. Choose a file to see what it imports, what imports it and how far a change there could reach. To stay readable, it draws about 26 files, with at most one arrow into each until you choose one, and says what it left out.

**The questions** are about this code, not trivia:

| Type | What it asks |
|---|---|
| Architecture | Why is the work split this way, and what would the alternative cost? |
| Trace the call | Follow one input through several functions. What comes out? |
| What breaks? | If this function behaved differently, who goes wrong, and how? |
| Design decision | Why this choice and not that one? |
| Spot the change | One line was altered. What goes wrong? |
| Run it | Predict a small Python function from the repo |
| What depends on it? | Which files are affected by a change here? |

AI-written questions must quote the code. Plain code looks for each quote in the real file and drops a question without enough real evidence. The app would rather ask three good questions than five doubtful ones.

<div align="center">
<img src="docs/images/repo-result.png" alt="The same repo map after a viva, with files marked Proven, Shaky and Gap" width="900">
</div>

**What gets read:** up to 80 files and 1 MB, most important first. Files over 100 KB, generated files, dependencies and anything that may hold secrets are skipped. The page always states how much it read.

## Inside the website viva

<div align="center">
<img src="docs/images/website-result.png" alt="A Kubernetes documentation page's headings, coloured by how well the student understood each section" width="900">
</div>

The map is the page's own heading structure. Questions come in three types: **main idea**, **reason** and **consequence**. Each rests on a short quote that plain code has found on the page. The app shows headings and brief quotes, and links to the page for the rest.

It reads what the server sends, so pages that need JavaScript or a login won't work.

## Safety and privacy

- **Untrusted by default.** Student code, repo text and web pages are treated as data. They are marked off in prompts, and shown as plain text.
- **Careful page fetching.** Only `https`, and never a private or local address. The address is checked in the same lookup the connection uses, then again on every redirect. Limits: 3 redirects, 1 MB, 8 seconds.
- **What is sent to the AI service:** the code or text a question is about, outlines and a shortened README for repos, and your answers. Don't use private code or private links.
- **No accounts, database or analytics.**
- **Keys stay on the server.** Logs record which model was used and why, never what a student wrote.

## Run it yourself

You need [Node.js](https://nodejs.org). Python 3 is needed only for the engine's tests.

```bash
git clone https://github.com/S-Raha23/Prove-It.git
cd Prove-It
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. To turn on the AI features, add an OpenAI API key to `.env.local`.

| Variable | Purpose |
|---|---|
| `LLM_API_KEY` | Your OpenAI key. Leave it empty to run without AI |
| `LLM_BASE_URL` | The API address |
| `LLM_MODEL` | The model that answers first |
| `LLM_FALLBACK_MODEL` | The stronger model, asked once at most |
| `LLM_FALLBACK_DAILY_LIMIT` | The most stronger-model calls per day, 60 by default |

**Tests**

```bash
node --test tests/*.mjs
python -m unittest tests/test_engine.py
```

**Deploying:** import the repo into Vercel and add the same variables. The AI routes allow 40 requests per IP address every 10 minutes. That count and the daily limit are kept in memory, so treat them as best-effort and set a spending limit in your OpenAI account.

## Project structure

```text
app/
  page.tsx            The screens and how they connect
  api/                Server routes: AI calls and page reading
components/           The interface: vivas, maps, reveal and results
lib/
  engine.ts           Talks to Python in the Web Worker
  ai.ts               Every AI call: model choice, checks and limits
  github.ts, repo.ts  Read a repo, outline it and trace its imports
  flow.ts             Lays out the map from its entry points
  questions.ts        Builds repo questions and checks their evidence
  safe-fetch.ts       Fetches web pages safely
  extract.ts, page.ts Turn a page into sections and check its quotes
public/
  py/engine.py        Changes code, runs it, compares runs and scores
  pyworker.js         Runs the engine in the background
tests/                Engine, map, question and page tests
SPEC.md               The full design, in detail
```

## Limits

- Function vivas suit small Python functions with simple inputs and outputs.
- AI can misjudge an explanation. It can't change whether a prediction was right.
- A checked quote proves the code exists, not that the question about it is a good one.
- The repo map follows imports, not what happens at run time. Import arrows cover JavaScript, TypeScript and Python.
- Someone could ask another AI for the answers, so it works best for self-practice or a supervised viva.

**Prove It gives practice feedback. It isn't proof of who wrote the code, and it shouldn't be used alone to grade or accuse anyone.**

## Credits

The saved examples use [Click](https://github.com/pallets/click) by Pallets, and [Cluster Architecture](https://kubernetes.io/docs/concepts/architecture/) by The Kubernetes Authors, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Python runs in the browser thanks to [Pyodide](https://pyodide.org).
