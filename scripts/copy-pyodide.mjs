// Copies the Python runtime from node_modules into public/, so the site serves
// it itself. Runs automatically before dev and build (predev / prebuild).
import { cpSync, mkdirSync } from "node:fs";
const files = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];
mkdirSync("public/pyodide", { recursive: true });
for (const f of files) cpSync(`node_modules/pyodide/${f}`, `public/pyodide/${f}`);
console.log("Pyodide copied to public/pyodide");
