// Copies the LaTeX engine's web worker into public/, so the browser loads it from this app
// rather than from a bundler-generated path. Runs before `next dev` and `next build`.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
// The package's entry point is src/index.js; the worker sits next to it.
const src = path.join(path.dirname(require.resolve("@siglum/engine")), "worker.js");
mkdirSync("public/latex", { recursive: true });
copyFileSync(src, "public/latex/worker.js");
console.log("copied LaTeX worker to public/latex/worker.js");
