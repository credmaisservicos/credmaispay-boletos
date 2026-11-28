const { createHash } = require("node:crypto");
const { createReadStream } = require("node:fs");
const { lstat, readdir, readlink, realpath } = require("node:fs/promises");
const { join } = require("node:path");

const roots = ["/app/.next", "/app/package.json", "/app/public", "/app/server.js"];
const pinoAlias = /^\/app\/\.next\/node_modules\/pino-[a-f0-9]+$/;
const pinoPackage = /^\/app\/node_modules\/\.pnpm\/pino@[^/]+\/node_modules\/pino$/;
const records = [];
const uid = process.getuid(), gid = process.getgid();

async function walk(path) {
  const stat = await lstat(path);
  const name = path.slice(1);
  if (pinoAlias.test(path)) {
    if (!stat.isSymbolicLink() || stat.uid !== 0 || stat.gid !== 0 || (stat.mode & 0o7777) !== 0o777) {
      throw Error("Invalid Pino alias " + path);
    }
    const target = await readlink(path);
    if (!pinoPackage.test(target) || await realpath(path) !== target || !(await lstat(join(target, "pino.js"))).isFile()) {
      throw Error("Invalid Pino target " + path);
    }
    records.push([name, "pino"]);
    return;
  }

  if (stat.uid !== uid || stat.gid !== gid) throw Error("Unexpected application file ownership " + path);
  const mode = stat.mode & 0o7777;
  if (stat.isDirectory()) {
    records.push([name, "dir", mode]);
    for (const child of await readdir(path)) await walk(join(path, child));
  } else if (stat.isFile()) {
    const hash = createHash("sha256");
    for await (const data of createReadStream(path)) hash.update(data);
    records.push([name, "file", mode, hash.digest("hex")]);
  } else {
    throw Error("Unexpected application file type " + path);
  }
}

async function main() {
  if (uid === 0 || !/^[a-f0-9]{64}$/.test(process.argv[2] ?? "")) throw Error("Invalid application fingerprint check");
  for (const root of roots) await walk(root);
  records.sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const hash = createHash("sha256");
  for (const record of records) hash.update(JSON.stringify(record) + "\n");
  if (hash.digest("hex") !== process.argv[2]) throw Error("Application tree differs from the complete artifact");
  console.log("Application tree matches the complete artifact");
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
