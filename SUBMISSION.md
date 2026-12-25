# Submission kit

Replace every [bracket]. Delete any sentence that isn't true of your final build.

## Devpost text

**Project name:** Prove It
**Tagline:** You submitted the code. Can you prove you understand it?

### Inspiration
AI can now write a student's homework, and AI detectors only guess at who wrote it. We think that's the wrong question. What matters is whether the student understands it. A viva answers that well, but one teacher can't hold one for every student. [Add one true sentence about when you or a classmate submitted code you couldn't explain.]

### What it does
Paste a Python function. Prove It makes one tiny change, such as `>` to `>=`, and asks what the code returns now, and why. Then it runs the changed code and shows the exact step where the two versions split. After up to five questions, your code becomes a heatmap of what you've proven, where you're shaky and where the gaps are.

### How we built it
- **Mutation engine:** Python's syntax tree is used to make small, valid changes. Each is run, and only changes with a checkable effect become questions. Some are traps where the output stays the same.
- **Execution as truth:** Python runs in the browser through Pyodide, inside a Web Worker. The real output decides whether a prediction is right.
- **AI examiner:** an LLM ([final model name]) suggests test inputs, marks the student's reasoning against the verified run, asks a follow-up and writes the summary. It must quote the student's own words as evidence.
- **App:** Next.js, TypeScript, Tailwind and Vercel.
- **Development:** we used Claude to help plan and write the engine and Claude Code to help build the app.

### Responsible AI
AI never decides whether a prediction is correct. If it fails, the viva still works. Student text is treated as data, not instructions. We tell users what is sent to the AI service. The result is practice feedback, not evidence of cheating.

### Challenges
[Two real problems you hit tonight and how you solved them.]

### Accomplishments
[What you're proud of. Include test results only if you ran them.]

### What we learned
[One technical lesson and one about learning with AI.]

### Limits and what's next
It supports small Python functions with simple inputs. Someone could still ask another AI for the answers, so it suits self-practice or supervised vivas best. Next: a classroom mode, more languages and a pilot with a teacher.

**Built with:** nextjs, typescript, tailwindcss, python, pyodide, webassembly, [model], vercel

---

## Video script (aim for 2:30)

| Time | Show | Say |
|---|---|---|
| 0:00 | Working code, then the finished heatmap | "This code works. I submitted it. But these red lines are the parts I couldn't explain." |
| 0:15 | Start screen | "AI detectors guess who wrote code. Prove It checks whether you understand it." |
| 0:28 | "Second largest" question 1, the changed `>` | "It changes one character and asks: what happens now?" |
| 0:42 | Type a wrong prediction and a reason, then run | "I'll say 3. It doesn't ask an AI if I'm right. It runs the code." |
| 0:58 | Reveal and split step. Pause for two seconds | "It returns 5. And here's the exact step where the two versions split." |
| 1:15 | AI feedback and follow-up | "AI marks my reasoning against that real run, and asks about the idea I missed." |
| 1:35 | Quick cuts to the result | "Five questions later, I know exactly what to study." |
| 1:50 | Architecture diagram | "Python runs in the browser. Execution decides the facts; AI examines the reasoning. If AI fails, the viva still works." |
| 2:10 | Honest limits | "It isn't a cheating detector. It's practice for students, and a starting point for teachers." |
| 2:22 | Logo and link | "You submitted the code. Can you prove it?" |

Rehearse once. Record at 1080p with the browser at 125% zoom, notifications off. Check that question 1 is still the `>` change; if not, match your words to the screen. Upload to YouTube as Unlisted or Public, then open it in a private window.

## Questions judges may ask
- **Can't they ask ChatGPT?** Yes, at home. Use it for self-practice or supervised vivas. We say so openly.
- **Why not let an LLM write the questions?** It can be wrong about what code does. Running the code can't be, for that input.
- **What does AI add?** Execution can check an answer, but not an explanation.
- **Is this new?** Mutation testing is an established way to test software. We use it to test the reader. Don't claim to be the first unless you've checked.

## Final checks
- [ ] Live link works in a private window and on a phone
- [ ] GitHub repo is public, with setup steps and no keys
- [ ] Video plays without signing in
- [ ] 4 to 5 screenshots: question, reveal, heatmap, mobile, architecture
- [ ] Every [bracket] is replaced and every claim is true
- [ ] All teammates added; Best Beginner Hack chosen if it's offered and you qualify
- [ ] Devpost says **Submitted**, not Draft, by 2:30 AM IST
