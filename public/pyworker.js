// Module worker. Start with: new Worker("/pyworker.js", { type: "module" })
// Send {id, cmd, ...}. Receive {type:"ready"} | {type:"fatal",error} | {id, result}.
import { loadPyodide } from "/pyodide/pyodide.mjs"; // copied by scripts/copy-pyodide.mjs

let handle;
const ready = (async () => {
  const [py, src] = await Promise.all([
    loadPyodide({ indexURL: "/pyodide/" }),
    fetch("/py/engine.py").then((r) => {
      if (!r.ok) throw new Error("engine.py not found");
      return r.text();
    }),
  ]);
  py.runPython(src);
  handle = py.globals.get("handle");
  postMessage({ type: "ready" });
})();
ready.catch((e) => postMessage({ type: "fatal", error: String(e) }));

onmessage = async ({ data }) => {
  const { id, ...payload } = data;
  try {
    await ready;
    postMessage({ id, result: JSON.parse(handle(JSON.stringify(payload))) });
  } catch (e) {
    postMessage({ id, result: { ok: false, error: String(e) } });
  }
};
