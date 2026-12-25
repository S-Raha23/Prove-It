/** AI text with `code` set in the code font. Everything stays text. */
export function Prose({ children }: { children: string }) {
  return children.split(/`([^`\n]+)`/).map((part, i) => (i % 2 ? <code key={i} className="font-mono text-[0.9em]">{part}</code> : part));
}
