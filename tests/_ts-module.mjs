import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const nodeRequire = createRequire(import.meta.url);

/** Loads a TypeScript source of src/ as CommonJS, resolving only the names in `overrides` (everything else is the real node module). */
export function loadTs(relativePath, overrides = {}, env = {}) {
  const source = readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  const resolve = (name) => {
    if (name in overrides) return overrides[name];
    if (name === "@/lib/provider-observability") return { fetchProvider: (_provider, ...args) => (overrides.fetch ?? globalThis.fetch)(...args) };
    return name.startsWith("node:") ? nodeRequire(name) : {};
  };
  new Function("require", "module", "exports", "process", "fetch", "Buffer", js)(resolve, module, module.exports, { env }, overrides.fetch ?? globalThis.fetch, Buffer);
  return module.exports;
}
