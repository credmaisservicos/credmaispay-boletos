import { mkdir, writeFile } from "node:fs/promises";
import { buildApiOpenApi } from "../src/lib/store/api-openapi.ts";
import { buildApiCollection } from "../src/lib/store/api-guide.ts";

const directory = new URL("../docs/api/", import.meta.url);
await mkdir(directory, { recursive: true });
await Promise.all([
  writeFile(new URL("openapi.json", directory), `${JSON.stringify(buildApiOpenApi(), null, 2)}\n`, "utf8"),
  writeFile(new URL("collection.postman.json", directory), `${JSON.stringify(buildApiCollection(), null, 2)}\n`, "utf8"),
]);
