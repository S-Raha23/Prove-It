// Reads a public repo straight from GitHub in the visitor's browser. Nothing here touches our server.
import { findEntries, findUnread, type Entry, type Unread } from "./flow";
import {
  MAX_FILES, importGraph, importTargets, isManifest, isTsConfig, languageOf, looksGenerated, outline, selectFiles,
  type Edge, type Outline, type TreeFile,
} from "./repo";

const AT_ONCE = 8;
const FILE_TIMEOUT_MS = 15_000;
const LIST_TIMEOUT_MS = 30_000;

/** A problem with a message that is safe to show and says what to do next. */
export class RepoError extends Error {}

export type RepoScan = {
  name: string; // owner/repo
  branch: string;
  /** Everything was read at this commit, so links to its lines never move. */
  commit: string;
  description: string;
  readme: string;
  outlines: Outline[];
  edges: Edge[];
  /** Every file in the repo, of any kind. */
  allFiles: number;
  codeFiles: number;
  /** Indexes of outlines that import repo files we didn't read. */
  openEnded: number[];
  /** Where the program or library starts. */
  entries: Entry[];
  /** Files that matter to the ones we read, but that we didn't read. */
  unread: Unread[];
  /** README, tsconfig and package files that were read as well. */
  extraFiles: string[];
  skipped: Record<string, number>;
  failed: number;
  truncated: boolean;
  /** Contents of the files read, by path, and every path in the repo. Both stay in the browser. */
  sources: Record<string, string>;
  paths: string[];
};

export type Progress = { step: "finding" } | { step: "reading"; done: number; total: number };

export function parseRepoUrl(input: string): { owner: string; repo: string; ref: string | null } | null {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^?#]+?))?\/?(?:[?#].*)?$/i.exec(input.trim());
  if (!m || /^\.+$/.test(m[2])) return null;
  try {
    return { owner: m[1], repo: m[2], ref: m[3] ? decodeURIComponent(m[3]) : null };
  } catch {
    return null;
  }
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

async function api(path: string, signal: AbortSignal, accept = "application/vnd.github+json"): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`https://api.github.com/${path}`, {
      headers: { accept },
      signal: AbortSignal.any([signal, AbortSignal.timeout(LIST_TIMEOUT_MS)]),
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new RepoError("GitHub didn't answer. Check your connection and try again.");
  }
  if (response.status === 429 || (response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after")))) {
    const reset = Number(response.headers.get("x-ratelimit-reset"));
    const when = reset ? new Date(reset * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
    throw new RepoError(
      `GitHub limits how many repos you can look up each hour, and you've reached it. ${when ? `Try again after ${when}.` : "Try again in a few minutes."} You can still paste a function.`,
    );
  }
  return response;
}

const failure = (status: number) => new RepoError(`GitHub couldn't open this repo (error ${status}). Try again, or try another repo.`);
const EMPTY = "This repo is empty. Push some code to it, or try another repo.";

async function readTree(owner: string, repo: string, refs: string[], signal: AbortSignal) {
  for (const ref of refs) {
    const found = await api(`repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`, signal, "application/vnd.github.sha");
    if (found.status === 409) throw new RepoError(EMPTY);
    if (found.status === 404 || found.status === 422) continue;
    if (!found.ok) throw failure(found.status);
    const commit = (await found.text()).trim();
    const response = await api(`repos/${owner}/${repo}/git/trees/${commit}?recursive=1`, signal);
    if (response.status === 404) throw new RepoError(EMPTY);
    if (!response.ok) throw failure(response.status);
    const { tree, truncated } = (await response.json()) as {
      tree: { path: string; type: string; mode: string; size?: number }[];
      truncated: boolean;
    };
    // Symlinks (mode 120000) hold only a path, not code.
    const files: TreeFile[] = tree.filter((t) => t.type === "blob" && t.mode !== "120000").map((t) => ({ path: t.path, size: t.size ?? 0 }));
    return { ref, commit, files, truncated };
  }
  throw new RepoError(`There's no branch called "${refs[0]}" in this repo. Check the link, or leave out the part after /tree/.`);
}

export async function scanRepo(url: string, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<RepoScan> {
  const link = parseRepoUrl(url);
  if (!link) throw new RepoError("That isn't a GitHub repo link. Use one like github.com/owner/repo.");
  onProgress({ step: "finding" });

  const response = await api(`repos/${link.owner}/${link.repo}`, signal);
  if (response.status === 404) throw new RepoError("We can't find that repo. Check the spelling. If it's private, we can't read it: only public repos work.");
  if (!response.ok) throw failure(response.status);
  const info = (await response.json()) as { full_name: string; default_branch: string; description: string | null };
  const [owner, repo] = info.full_name.split("/");

  // Branch names may contain slashes, and a link may also point at a folder inside a branch.
  const refs = link.ref ? [...new Set([link.ref, link.ref.split("/")[0]])] : [info.default_branch];
  const { ref, commit, files, truncated } = await readTree(owner, repo, refs, signal);
  if (!files.length) throw new RepoError(EMPTY);

  const all = new Set(files.map((f) => f.path));
  const first = selectFiles(files, repo);
  if (!first.read.some((f) => languageOf(f.path)))
    throw new RepoError("We found no code we can read here. We support JavaScript, TypeScript and Python best, and outline other common languages.");

  const contents = new Map<string, string>();
  let done = 0;
  let failed = 0;
  const readAll = async (list: TreeFile[], total: number) => {
    let next = 0;
    onProgress({ step: "reading", done, total });
    const worker = async () => {
      while (next < list.length) {
        const { path } = list[next++];
        try {
          const file = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${commit}/${encodePath(path)}`, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(FILE_TIMEOUT_MS)]),
          });
          if (!file.ok) throw new Error(String(file.status));
          contents.set(path, await file.text());
        } catch (e) {
          if (signal.aborted) throw e;
          failed++;
        }
        onProgress({ step: "reading", done: ++done, total });
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
  };
  const configFiles = () => new Map([...contents].filter(([p]) => isTsConfig(p)));

  // Round one reads the best-ranked files. If more can be read, round two favours what those import.
  await readAll(first.read, Math.min(MAX_FILES, first.codeFiles + first.read.filter((f) => !languageOf(f.path)).length));
  const importers = new Map<string, number>();
  const readSoFar = [...contents].filter(([p]) => languageOf(p)).map(([path, content]) => ({ path, content }));
  for (const target of importTargets(readSoFar, all, configFiles()).flat()) importers.set(target, (importers.get(target) ?? 0) + 1);
  const { read, codeFiles, skipped } = selectFiles(files, repo, { read: first.read, importers });
  if (read.length > first.read.length) await readAll(read.slice(first.read.length), read.length);

  const code: { path: string; content: string }[] = [];
  let generated = 0;
  for (const { path } of read) {
    const content = contents.get(path);
    if (content === undefined || !languageOf(path)) continue;
    if (looksGenerated(content)) generated++;
    else code.push({ path, content });
  }
  if (!code.length)
    throw new RepoError(failed ? "GitHub stopped sending files. Wait a minute, then scan again." : "All the code here looks generated or minified, so there's nothing useful to map.");

  const extraFiles = [...contents.keys()].filter((p) => !languageOf(p));
  const known = new Set(code.map((f) => f.path));
  const targets = importTargets(code, all, configFiles(), true);
  const outlines = code.map((f) => outline(f.path, f.content));
  const edges = importGraph(code, all, configFiles());
  const manifests = new Map([...contents].filter(([p]) => isManifest(p)));
  return {
    name: info.full_name,
    branch: ref,
    commit,
    description: info.description ?? "",
    readme: contents.get(extraFiles.find((p) => /^readme/i.test(p)) ?? "") ?? "",
    outlines,
    edges,
    entries: findEntries({ outlines, edges, sources: new Map(code.map((f) => [f.path, f.content])), manifests, all }),
    unread: findUnread(files, outlines, importTargets(code, all, configFiles())),
    openEnded: targets.flatMap((t, i) => (t.every((p) => known.has(p) || !languageOf(p)) ? [] : [i])),
    allFiles: files.length,
    codeFiles: codeFiles - generated,
    extraFiles,
    skipped: generated ? { ...skipped, generated: (skipped.generated ?? 0) + generated } : skipped,
    failed,
    truncated,
    // Configs stay too: aliases are needed again to find import lines.
    sources: Object.fromEntries([...code.map((f) => [f.path, f.content]), ...configFiles()]),
    paths: files.map((f) => f.path),
  };
}

/** What was read, stated plainly, e.g. "Read 74 of 1,240 code files, chosen by importance". */
export function coverage(scan: RepoScan): string {
  const n = (x: number) => x.toLocaleString("en");
  const read = scan.outlines.length;
  const first = scan.truncated
    ? `Read ${n(read)} of at least ${n(scan.codeFiles)} code files, chosen by importance`
    : read === scan.codeFiles
      ? `Read ${read === 1 ? "the only code file" : `all ${n(read)} code files`}`
      : `Read ${n(read)} of ${n(scan.codeFiles)} code files, chosen by importance`;
  const readme = scan.extraFiles.some((p) => /^readme/i.test(p));
  const configs = scan.extraFiles.length - (readme ? 1 : 0);
  const extra = [readme ? "the README" : "", configs ? `${configs} config ${configs === 1 ? "file" : "files"}` : ""].filter(Boolean);
  return `${first}${extra.length ? `, plus ${extra.join(" and ")}` : ""}.`;
}
