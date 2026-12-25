// Server side: reads the browser's list of files and outlines, and writes it out for a prompt.
import { isObject, text } from "./ai";
import { MAX_FILES } from "./repo";

export function readListing(files: unknown): { paths: string[]; listed: string[] } {
  if (!Array.isArray(files) || !files.length || files.length > MAX_FILES) throw new Error("invalid input");
  const paths: string[] = [];
  const listed = files.map((f: unknown, i) => {
    if (!isObject(f) || typeof f.lines !== "number" || !Array.isArray(f.outline) || !Array.isArray(f.imports)) throw new Error("invalid input");
    paths.push(text(f.path, 400, 1));
    const outline = f.outline.map((item) => text(item, 120)).join("; ");
    const imports = f.imports.filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < files.length);
    return `${i + 1}. ${paths[i]} (${f.lines} lines)${outline ? `\n   ${outline}` : ""}${imports.length ? `\n   imports files: ${imports.map((n) => n + 1).join(", ")}` : ""}`;
  });
  return { paths, listed };
}
