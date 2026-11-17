// Builds public/sw.js from sw/sw.template.js: inlines the pure routing
// function (transpiled from TypeScript) and writes a build id into the file,
// so every build gives the browser new bytes to reinstall (ADR-0023,
// decision 8). Run by `pnpm build` and, for a dev check, `pnpm sw:generate`.
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("..", import.meta.url));

const routingSource = await readFile(
  `${root}sw/get-request-route.ts`,
  "utf8",
);
const routing = ts
  .transpileModule(routingSource, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2020,
    },
  })
  .outputText.replace(/^export \{[^}]*\};?\s*$/gm, "");
const template = await readFile(`${root}sw/sw.template.js`, "utf8");
const buildId = `${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;

await writeFile(
  `${root}public/sw.js`,
  template
    .replace("__BUILD_ID__", buildId)
    .replace("/* __ROUTING__ */", routing),
);
console.warn(`public/sw.js generated, build ${buildId}`);
