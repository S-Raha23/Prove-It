# Prove It

You submitted the code. Can you prove you understand it?

## Setup
1. `npm install`
2. Copy `.env.example` to `.env.local` and add your OpenAI API key. The app also works without a key: predictions are still marked by running the code.
3. `npm run dev`, then open http://localhost:3000

Tests: `python -m unittest tests/test_engine.py` and `node --test tests/*.mjs`

## Repo map
Give the app a public GitHub repo and it draws a map of its parts. Your browser reads up to 80 files (1 MB) straight from GitHub, using your own limit of 60 lookups an hour; each scan uses three. Plain code finds the entry points, outlines, imports and arrows. AI only names and groups the files.

The map starts at the entry points on the left and runs to the files everything relies on. To stay readable it draws about 26 files at most, with at most one arrow into each, and says how many it left out. Choose a file to see all its links, how far a change there can reach, and what it defines. Files over 100 KB are shown as "not read". Without AI, files are grouped by folder. Imports between monorepo packages by package name aren't traced yet.

## Repo viva
"Start my viva" asks up to five technical questions about the scanned repo: its architecture, a call traced through several functions, what breaks if a function changes, a design decision, a line with a bug in it, and a small Python function to run in your head. A question is shown only if plain code found its exact quotes in the scanned files, so some repos get fewer than five. AI marks written answers against the quoted lines. "Run it" is decided by running the code. Files over the size limit aren't read, so no question covers them. Without AI, you get only questions about the import graph and "Run it".

"Try the saved example" loads `public/example-repo.json`, a real scan of pallets/click with its questions, so it works when GitHub or the AI service doesn't. To refresh it, run the app with `npm run dev`, scan the repo and choose "Save as the example" on the map, then put the file in `public/`.

## Website viva
The "Website" tab does the same for one public web page. Our server fetches it: https only, no private or local addresses (checked after DNS and again on every redirect), at most 3 redirects, 1 MB and 8 seconds, HTML only, no cookies. The map is the page's own heading structure. AI writes up to five questions about ideas, reasons and consequences, and each is shown only if plain code found its quote of under 15 words on the page. The app shows headings and those quotes, and links to the page for the rest.

It reads what the server sends, so pages built by JavaScript or behind a login don't work. Without AI, the questions are general ones built from the headings, and answers aren't marked. The page's text is sent to the AI service, so don't use private links. HTML is parsed with `parse5`.

"Try the saved example" loads `public/example-page.json`: the headings, questions and a few passages of [Cluster Architecture](https://kubernetes.io/docs/concepts/architecture/) by The Kubernetes Authors, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). To refresh it, read that page under `npm run dev` and choose "Save as the example".

## AI models
The cheaper model (`LLM_MODEL`) answers first. The stronger one (`LLM_FALLBACK_MODEL`) is asked once, only when a check in the code rejects the first reply. `LLM_FALLBACK_DAILY_LIMIT` caps those calls per day (default 60, counted in UTC); after that the app uses its no-AI fallbacks.

## Limits are best-effort
The AI routes allow 40 requests per IP address every 10 minutes. One repo or website viva uses up to about 20, so a few people on the same network can reach it. That count and the daily fallback count are kept in memory, so both are best-effort on serverless: each instance counts separately and forgets its counts when it restarts. For a hard cap on cost, set a spending limit in your OpenAI account.
