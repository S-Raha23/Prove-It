import { UNTRUSTED, askModel, fence, isObject, route, text } from "@/lib/ai";
import { MAX_FILES, MAX_MAP_CHARS, type Component } from "@/lib/repo";

export const maxDuration = 45;

const INSTRUCTIONS = `You explain how a code repository is organised, to someone about to be asked questions about it. You get its file outlines, which files import which, and a shortened README. You do not get the code itself.

"summary": one plain sentence of at most 30 words saying what the project does and for whom.

"components": 4 to 8 parts that together explain how the project works. Use fewer only if there are under 12 files.
- Group by responsibility, the way a developer on the project would describe it on a whiteboard, not simply by folder. Use the outlines and imports as evidence.
- "name": 1 to 4 plain words, such as "Request routing". No file names.
- "purpose": one plain sentence of at most 20 words saying what this part is responsible for.
- "files": the numbers of the files in it, from the list. Put each file in exactly one component, and place every file you can. Tests and examples may share one component.

Only say what the outlines, imports or README support. If something is unclear, describe it in general terms rather than guessing.

${UNTRUSTED}`;

type MapReply = { summary: string; components: Component[] };

export const POST = route(async (body) => {
  const repo = text(body.repo, 200, 1);
  const description = text(body.description, 300);
  const readme = text(body.readme, 4_000);
  if (!Array.isArray(body.files) || !body.files.length || body.files.length > MAX_FILES) return null;
  const count = body.files.length;
  const paths: string[] = [];
  const listed = body.files.map((f: unknown, i) => {
    if (!isObject(f) || typeof f.lines !== "number" || !Array.isArray(f.outline) || !Array.isArray(f.imports)) throw new Error("invalid input");
    paths.push(text(f.path, 400, 1));
    const outline = f.outline.map((item) => text(item, 120)).join("; ");
    const imports = f.imports.filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < count);
    return `${i + 1}. ${paths[i]} (${f.lines} lines)${outline ? `\n   ${outline}` : ""}${imports.length ? `\n   imports files: ${imports.map((n) => n + 1).join(", ")}` : ""}`;
  });
  const wrap = fence();
  const needed = count >= 12 ? 4 : count >= 6 ? 2 : 1;

  const answer = await askModel<MapReply>({
    name: "repo-map",
    timeouts: [18_000, 25_000], // 43 seconds at most, inside maxDuration
    instructions: INSTRUCTIONS,
    input: [
      wrap("repository", `${repo}\n${description}`),
      wrap("readme", readme || "(none)"),
      `${count} files. "kind name:line" lists what each file defines.`,
      wrap("files", listed.join("\n")),
    ].join("\n\n"),
    properties: {
      summary: { type: "string" },
      components: {
        type: "array",
        items: {
          type: "object",
          properties: { name: { type: "string" }, purpose: { type: "string" }, files: { type: "array", items: { type: "integer" } } },
          required: ["name", "purpose", "files"],
          additionalProperties: false,
        },
      },
    },
    validate: ({ summary, components }) => {
      if (typeof summary !== "string" || !summary.trim() || summary.length > 400 || !Array.isArray(components)) return { problem: "wrong shape" };
      let claimed = 0;
      let unknown = 0;
      const used = new Set<number>();
      const kept: Component[] = [];
      for (const c of components) {
        if (!isObject(c) || typeof c.name !== "string" || typeof c.purpose !== "string" || !Array.isArray(c.files)) return { problem: "wrong shape" };
        const files: string[] = [];
        for (const n of c.files) {
          claimed++;
          if (!Number.isInteger(n) || n < 1 || n > count) unknown++;
          else if (!used.has(n)) {
            used.add(n);
            files.push(paths[n - 1]);
          }
        }
        const name = c.name.trim().slice(0, 60);
        if (name && c.purpose.trim() && files.length && kept.length < 8)
          kept.push({ id: `part-${kept.length + 1}`, name, purpose: c.purpose.trim().slice(0, 300), files });
      }
      if (claimed && unknown / claimed > 0.3) return { problem: "too many unknown file paths" };
      if (kept.length < needed) return { problem: "too few valid components" };
      return { value: { summary: summary.trim(), components: kept } };
    },
  });
  return answer?.value ?? null;
}, MAX_MAP_CHARS + 1_000);
