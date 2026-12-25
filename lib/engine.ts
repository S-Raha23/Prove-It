// Typed client for public/pyworker.js. Browser only: call getEngine() from an
// effect or event handler, never while rendering.

export type AnswerKind = "value" | "error" | "timeout";
export type Reasoning = 0 | 1 | 2 | null; // null = AI was unavailable
export type LineStatus = "proven" | "shaky" | "gap" | "untested";

export type FunctionInfo = { name: string; line: number; args: string[] };
export type RejectedInput = { input: string; reason: string };
export type TraceStep = { line: number; vars: Record<string, string> };

export type Why = {
  step: number | null; // null when the change has no effect
  line: number | null;
  vars: { name: string; original: string; mutant: string }[];
  text: string;
};

export type Question = {
  id: number;
  line: number;
  kind: string;
  label: string;
  before: string; // trimmed: restore the indentation when showing it
  after: string;
  input: string;
  call: string;
  originalOutput: string;
  mutantSource: string;
  answerKind: AnswerKind;
  answer: string;
  trap: boolean;
  why: Why;
  trace: TraceStep[]; // first 40 steps only, so why.step may lie beyond it
};

export type LineResult = { line: number; correct: boolean; reasoning: Reasoning };

export type BeliefCandidate = { line: number; replacement: string; misconception: string };
export type BeliefTest = { input: string; call: string; answerKind: AnswerKind; answer: string; beliefAnswer: string };
export type BeliefMatch = { line: number; before: string; after: string; misconception: string; test: BeliefTest | null };

type Failure = { ok: false; error: string };

type Commands = {
  analyze: {
    payload: { source: string };
    result: { ok: true; functions: FunctionInfo[] } | (Failure & { line?: number });
  };
  questions: {
    payload: { source: string; func: string; inputs: string[]; n?: number };
    result:
      | { ok: true; questions: Question[]; rejected: RejectedInput[]; testableLines: number[] }
      | (Failure & { rejected?: RejectedInput[] });
  };
  check: {
    payload: { answerKind: AnswerKind; answer: string; givenKind: AnswerKind; given: string };
    result: { ok: true; correct: boolean } | Failure;
  };
  belief: {
    payload: {
      program: string;
      func: string;
      input: string;
      givenKind: AnswerKind;
      given: string;
      candidates: BeliefCandidate[];
      inputs: string[];
    };
    result: { ok: true; tried: number; match: BeliefMatch | null } | Failure;
  };
  heatmap: {
    payload: { results: LineResult[]; testableLines: number[] };
    result:
      | {
          ok: true;
          lines: Record<string, { status: LineStatus; score: number | null }>;
          score: number;
          tested: number;
          testable: number;
        }
      | Failure;
  };
};

type Command = keyof Commands;
export type Payload<C extends Command> = Commands[C]["payload"];
export type Result<C extends Command> = Commands[C]["result"];

const START_TIMEOUT_MS = 45_000;
const REQUEST_TIMEOUT_MS = 12_000;

/** Thrown when Python itself is unavailable. Problems with the student's code
 *  come back as `{ ok: false, error }` instead. The message is safe to show. */
export class EngineError extends Error {
  constructor(
    readonly code: "start" | "timeout" | "crash",
    message: string,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

type Session = {
  worker: Worker;
  ready: Promise<void>;
  pending: Map<number, { resolve: (result: unknown) => void; reject: (error: EngineError) => void }>;
  /** Terminates the worker and rejects whatever is waiting on it. */
  close: (error: EngineError) => void;
};

export class Engine {
  private session: Session | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private nextId = 1;

  /** Starts Python if needed; resolves when it is ready. Safe to call again after a failure. */
  start(): Promise<void> {
    return (this.session ??= this.open()).ready;
  }

  analyze(payload: Payload<"analyze">) {
    return this.request("analyze", payload);
  }
  questions(payload: Payload<"questions">) {
    return this.request("questions", payload);
  }
  check(payload: Payload<"check">) {
    return this.request("check", payload);
  }
  belief(payload: Payload<"belief">) {
    return this.request("belief", payload);
  }
  heatmap(payload: Payload<"heatmap">) {
    return this.request("heatmap", payload);
  }

  // One request at a time. The worker is single-threaded, so a queued request
  // would otherwise spend its 12 seconds waiting for the one before it.
  private request<C extends Command>(cmd: C, payload: Payload<C>): Promise<Result<C>> {
    const run = this.queue.then(() => this.send(cmd, payload));
    this.queue = run.catch(() => {});
    return run;
  }

  private async send<C extends Command>(cmd: C, payload: Payload<C>): Promise<Result<C>> {
    await this.start();
    const session = this.session;
    if (!session) throw new EngineError("crash", "Python stopped unexpectedly. Please try again.");

    const id = this.nextId++;
    return new Promise<Result<C>>((resolve, reject) => {
      const timer = setTimeout(() => {
        session.close(new EngineError("timeout", "That code took too long. Try a smaller input."));
        this.start().catch(() => {}); // warm up a replacement; the next request reports any failure
      }, REQUEST_TIMEOUT_MS);
      session.pending.set(id, {
        resolve: (result) => {
          clearTimeout(timer);
          resolve(result as Result<C>);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      session.worker.postMessage({ ...payload, cmd, id }); // id last: samples carry an id too
    });
  }

  private open(): Session {
    const worker = new Worker("/pyworker.js", { type: "module" });
    const pending: Session["pending"] = new Map();
    let started = false;
    let markReady!: () => void;
    let failReady!: (error: EngineError) => void;
    const ready = new Promise<void>((resolve, reject) => {
      markReady = resolve;
      failReady = reject;
    });
    ready.catch(() => {}); // callers of start() still see the rejection

    const close = (error: EngineError) => {
      clearTimeout(startTimer);
      worker.terminate();
      if (this.session === session) this.session = null; // the next call opens a new worker
      failReady(error);
      for (const request of pending.values()) request.reject(error);
      pending.clear();
    };
    const session: Session = { worker, ready, pending, close };

    const startTimer = setTimeout(
      () => close(new EngineError("start", "Python took too long to load. Check your connection and try again.")),
      START_TIMEOUT_MS,
    );

    worker.onmessage = ({ data }) => {
      if (data.type === "ready") {
        started = true;
        clearTimeout(startTimer);
        markReady();
      } else if (data.type === "fatal") {
        console.error("Python failed to start:", data.error);
        close(new EngineError("start", "Python could not load. Check your connection and try again."));
      } else {
        const request = pending.get(data.id);
        pending.delete(data.id);
        request?.resolve(data.result);
      }
    };
    // Also fires when the worker script or one of its imports fails to load.
    worker.onerror = () =>
      close(
        started
          ? new EngineError("crash", "Python stopped unexpectedly. Please try again.")
          : new EngineError("start", "Python could not load. Check your connection and try again."),
      );

    return session;
  }
}

let shared: Engine | null = null;

/** The one engine for this tab. */
export function getEngine(): Engine {
  return (shared ??= new Engine());
}
