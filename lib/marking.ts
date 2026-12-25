// The rules every marked answer must pass, shared by the function viva and the repo viva.
import type { Checked, Json } from "./ai";

export type Judged = { reasoning: 0 | 1 | 2; evidence: string; feedback: string; followUp: string | null };

export const MARK_PROPERTIES = {
  evidence: { type: "string" },
  reasoning: { type: "integer", enum: [0, 1, 2] },
  feedback: { type: "string" },
  followUp: { type: ["string", "null"] },
};

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** `said` is everything the student wrote. The evidence must be an exact quote from it. */
export function checkMark({ evidence, reasoning, feedback, followUp }: Json, said: string[], hasFollowUp: boolean): Checked<Judged> {
  if (reasoning !== 0 && reasoning !== 1 && reasoning !== 2) return { problem: "wrong shape" };
  if (typeof feedback !== "string" || !feedback.trim() || feedback.length > 500) return { problem: "wrong shape" };
  if (typeof evidence !== "string") return { problem: "wrong shape" };
  const quote = squash(evidence);
  if (!quote || !said.some((s) => squash(s).includes(quote))) return { problem: "quote not in the student's text" };
  const next = typeof followUp === "string" && followUp.trim() && followUp.length <= 400 ? followUp.trim() : null;
  return { value: { reasoning, evidence: quote, feedback: feedback.trim(), followUp: reasoning < 2 && !hasFollowUp ? next : null } };
}
