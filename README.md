# Prove It

You submitted the code. Can you prove you understand it?

## Setup
1. `npm install`
2. Copy `.env.example` to `.env.local` and add your OpenAI API key. The app also works without a key: predictions are still marked by running the code.
3. `npm run dev`, then open http://localhost:3000

Engine tests: `python -m unittest tests/test_engine.py`

## Rate limit
The AI routes allow 40 requests per IP address every 10 minutes. The count is kept in memory, so it is best-effort on serverless: each instance counts separately and forgets its count when it restarts.
