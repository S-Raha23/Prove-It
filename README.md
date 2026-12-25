# Prove It

You submitted the code. Can you prove you understand it?

## Setup
1. `npm install`
2. Copy `.env.example` to `.env.local` and add your OpenAI API key. The app also works without a key: predictions are still marked by running the code.
3. `npm run dev`, then open http://localhost:3000

Tests: `python -m unittest tests/test_engine.py` and `node --test tests/test_repo.mjs`

## Repo map
Give the app a public GitHub repo and it draws a map of its parts. Your browser reads up to 80 files (1 MB) straight from GitHub, using your own limit of 60 lookups an hour; each scan uses two. Plain code finds the outlines, imports and arrows. AI only names and groups the files. Without AI, files are grouped by folder. Imports between monorepo packages by package name aren't traced yet.

## AI models
The cheaper model (`LLM_MODEL`) answers first. The stronger one (`LLM_FALLBACK_MODEL`) is asked once, only when a check in the code rejects the first reply. `LLM_FALLBACK_DAILY_LIMIT` caps those calls per day (default 60, counted in UTC); after that the app uses its no-AI fallbacks.

## Limits are best-effort
The AI routes allow 40 requests per IP address every 10 minutes. That count and the daily fallback count are kept in memory, so both are best-effort on serverless: each instance counts separately and forgets its counts when it restarts. For a hard cap on cost, set a spending limit in your OpenAI account.
