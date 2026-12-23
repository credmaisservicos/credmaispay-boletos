import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { createRequire } from "node:module";
import { createElement } from "react";
import ts from "typescript";

const nodeRequire = createRequire(import.meta.url);
const adminComponent = (name) => ({ children, ...props }) => createElement(name === "AdminSubmit" || name === "AdminCsvButton" ? "button" : "div", name === "AdminSubmit" || name === "AdminCsvButton" ? { type: "submit", ...props } : null, children);
const adminUi = new Proxy({
  AdminScreen: ({ children }) => createElement("main", null, children),
  AdminHeading: ({ title, description, actions }) => createElement("header", null, createElement("h1", null, title), description && createElement("p", null, description), actions),
  AdminPanel: ({ title, description, actions, children }) => createElement("section", null, title && createElement("h2", null, title), description && createElement("p", null, description), actions, children),
  AdminMetrics: ({ children }) => createElement("div", null, children),
  AdminMetric: ({ label, value, hint }) => createElement("div", null, createElement("span", null, label), createElement("strong", null, value), hint && createElement("small", null, hint)),
  AdminBadge: ({ children }) => createElement("span", null, children),
  AdminEmpty: ({ title, description, action }) => createElement("div", null, createElement("strong", null, title), description && createElement("p", null, description), action),
  AdminTable: ({ children, label }) => createElement("div", { role: "region", "aria-label": label }, createElement("table", null, children)),
  AdminAlert: ({ children }) => createElement("p", { role: "alert" }, children),
  AdminToolbar: ({ title, subtitle, eyebrow, children }) => createElement("header", null, eyebrow && createElement("small", null, eyebrow), createElement("h1", null, title), subtitle && createElement("p", null, subtitle), children),
  AdminTool: ({ label, href, form, disabled }) => disabled || (!href && !form) ? createElement("span", { "aria-disabled": "true" }, label) : form ? createElement("button", { type: "submit", form }, label) : createElement("a", { href }, label),
  AdminToolSeparator: () => null,
  AdminWorkspace: ({ filters, aside, children }) => createElement("div", null, filters, children, aside),
  AdminPagination: ({ label, page, count, pageSize, href }) => {
    const pages = Math.max(1, Math.ceil(count / pageSize));
    if (pages < 2) return null;
    const first = (page - 1) * pageSize + 1;
    const last = Math.min(page * pageSize, count);
    return createElement("nav", { className: "a2-pagination", "aria-label": label },
      createElement("span", null, `${first}–${last} de ${count}`),
      createElement("div", null,
        createElement("a", { href: href(Math.max(1, page - 1)), "aria-disabled": page === 1 || undefined }, "Anterior"),
        createElement("strong", null, `P\u00e1gina ${page} de ${pages}`),
        createElement("a", { href: href(Math.min(pages, page + 1)), "aria-disabled": page === pages || undefined }, "Pr\u00f3xima")));
  },
}, { get: (target, key) => target[key] ?? (typeof key === "string" && key.startsWith("Admin") ? adminComponent(key) : undefined) });
const adminModule = new Proxy({}, { get: (_target, key) => typeof key === "string" && key.startsWith("Admin") ? adminComponent(key) : undefined });

/** Loads a TypeScript source of src/ as CommonJS, resolving only the names in `overrides` (everything else is the real node module). */
export function loadTs(relativePath, overrides = {}, env = {}) {
  return run(relativePath, overrides, env, null);
}

/** Like loadTs, but relative `./` and `../` TypeScript imports load the real file (with the same overrides), so split modules keep working. */
export function loadTsTree(relativePath, overrides = {}, env = {}) {
  return run(relativePath, overrides, env, new Map());
}

function localFile(from, name) {
  const base = posix.join(posix.dirname(from), name);
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((candidate) => /\.tsx?$/.test(candidate) && existsSync(new URL(`../${candidate}`, import.meta.url)));
}

function run(relativePath, overrides, env, tree) {
  if (tree?.has(relativePath)) return tree.get(relativePath).exports;
  const source = readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  tree?.set(relativePath, module);
  const resolve = (name) => {
    if (name in overrides) return overrides[name];
    const local = tree && name.startsWith(".") && localFile(relativePath, name);
    if (local) return run(local, overrides, env, tree);
    if (name === "@/components/operator/admin-ui") return adminUi;
    if (name.startsWith("@/components/operator/admin-")) return adminModule;
    if (name === "@/lib/provider-observability") return { fetchProvider: (_provider, ...args) => (overrides.fetch ?? globalThis.fetch)(...args) };
    return name.startsWith("node:") ? nodeRequire(name) : {};
  };
  new Function("require", "module", "exports", "process", "fetch", "Buffer", js)(resolve, module, module.exports, { env }, overrides.fetch ?? globalThis.fetch, Buffer);
  return module.exports;
}
