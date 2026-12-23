import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";

const root = new URL("../", import.meta.url);

/** Source text with whitespace runs collapsed to one space, so formatting changes do not break text assertions. */
export function readSource(path) {
  return readFileSync(path instanceof URL ? path : new URL(path, root), "utf8").replace(/\s+/g, " ");
}

/**
 * All .ts/.tsx of a route or module folder (page plus the components split next to it), whitespace-collapsed.
 * Sub-folders that are routes of their own (have a page.tsx) are skipped. Accepts a file path: reads its folder.
 */
export function routeSource(path) {
  const dir = path.endsWith("/") ? path : statSync(new URL(path, root)).isDirectory() ? `${path}/` : path.replace(/[^/]+$/, "");
  const files = [];
  const walk = (folder) => {
    for (const name of readdirSync(new URL(folder, root)).sort()) {
      const child = `${folder}${name}`;
      if (statSync(new URL(child, root)).isDirectory()) {
        if (!existsSync(new URL(`${child}/page.tsx`, root))) walk(`${child}/`);
      } else if (/\.tsx?$/.test(name)) files.push(child);
    }
  };
  walk(dir);
  return files.map(readSource).join("\n");
}
